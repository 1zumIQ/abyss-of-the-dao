/** @vitest-environment jsdom */

import { act, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type {
  WorkshopAuthoringAssetsReadModelV1,
  WorkshopAuthoringStyleListV1,
} from '@/modules/authoring/domain';

import { DraftEditorProvider } from '../../state';
import { AssetStylesWorkspace } from './AssetStylesWorkspace';

const api = vi.hoisted(() => ({
  reorderStyles: vi.fn(),
}));

vi.mock('../../api/assets', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../api/assets')>()),
  reorderStyles: api.reorderStyles,
}));
vi.mock('../AuthoringIssues', () => ({ useAuthoringFieldIssues: () => [] }));

const draftId = '019f7920-0000-7000-8000-000000000001';
const assets = {
  draftId,
  revision: 1,
  assets: [],
} satisfies WorkshopAuthoringAssetsReadModelV1;
const styles = {
  draftId,
  revision: 1,
  styles: [
    { path: 'assets/a.css', byteLength: 1, order: 0 },
    { path: 'assets/b.css', byteLength: 1, order: 1 },
    { path: 'assets/c.css', byteLength: 1, order: 2 },
  ],
} satisfies WorkshopAuthoringStyleListV1;

describe('AssetStylesWorkspace style ordering', () => {
  beforeEach(() => {
    api.reorderStyles.mockReset();
    api.reorderStyles.mockImplementation(async (input: Readonly<{
      expectedRevision: number;
    }>) => ({ revision: input.expectedRevision + 1, changed: true }));
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('exposes reorder failure and restores the saved order', async () => {
    api.reorderStyles.mockRejectedValue(new Error('Offline'));
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace assets={assets} editable selectedStyle={null} styles={styles} />
      </DraftEditorProvider>,
    );
    fireEvent.click(screen.getByRole('button', { name: '下移 assets/a.css' }));
    await act(async () => { await vi.advanceTimersByTimeAsync(10_000); });
    await act(async () => { fireEvent.click(screen.getByRole('button', { name: '查看图片与样式错误' })); });
    expect(screen.getByRole('dialog', { name: '图片与样式错误' })).toHaveTextContent('已还原');
    expect(screen.getByRole('button', { name: '上移 assets/a.css' })).toBeDisabled();
  });

  it('saves only the final CSS order ten seconds after the latest move', async () => {
    render(
      <DraftEditorProvider draftId={draftId} revision={1}>
        <AssetStylesWorkspace
          assets={assets}
          editable
          selectedStyle={null}
          styles={styles}
        />
      </DraftEditorProvider>,
    );

    fireEvent.click(screen.getByRole('button', { name: '下移 assets/a.css' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5_000);
    });
    fireEvent.click(screen.getByRole('button', { name: '下移 assets/a.css' }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(9_999);
    });

    expect(api.reorderStyles).not.toHaveBeenCalled();

    await act(async () => {
      await vi.advanceTimersByTimeAsync(1);
    });

    expect(api.reorderStyles).toHaveBeenCalledOnce();
    expect(api.reorderStyles).toHaveBeenCalledWith({
      draftId,
      expectedRevision: 1,
      styleOrder: ['assets/b.css', 'assets/c.css', 'assets/a.css'],
    });
  });
});
