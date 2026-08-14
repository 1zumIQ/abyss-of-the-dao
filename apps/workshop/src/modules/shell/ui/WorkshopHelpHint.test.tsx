/** @vitest-environment jsdom */

import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

import { WorkshopHelpHint } from './WorkshopHelpHint';

describe('WorkshopHelpHint', () => {
  beforeAll(() => {
    vi.stubGlobal('ResizeObserver', class {
      observe(): void {}
      unobserve(): void {}
      disconnect(): void {}
    });
  });

  afterAll(() => vi.unstubAllGlobals());

  it('keeps help on demand and supports keyboard dismissal', async () => {
    render(
      <WorkshopHelpHint label="版本号">
        使用不带前缀的三段版本号。
      </WorkshopHelpHint>,
    );

    const trigger = screen.getByRole('button', { name: '查看版本号说明' });
    expect(screen.queryByText('使用不带前缀的三段版本号。'))
      .not.toBeInTheDocument();

    fireEvent.click(trigger);
    expect(await screen.findByRole('dialog', { name: '版本号说明' }))
      .toHaveTextContent('使用不带前缀的三段版本号。');

    fireEvent.keyDown(document, { key: 'Escape' });
    await waitFor(() => {
      expect(screen.queryByText('使用不带前缀的三段版本号。'))
        .not.toBeInTheDocument();
    });
  });
});
