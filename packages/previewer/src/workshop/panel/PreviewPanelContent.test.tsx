/** @vitest-environment jsdom */

import { createPreviewContextFixture } from '@daoyuan/previewer/testing/workshop-preview-context';
import { ToastProvider } from '@daoyuan/ui/toast';
import { act, render, screen } from '@testing-library/react';
import { expect, it, vi } from 'vitest';

import { PreviewPanelContent } from './PreviewPanelContent';

const commandsLoaded = vi.hoisted(() => vi.fn());

vi.mock('./PreviewDockCommands', () => {
  commandsLoaded();
  return { PreviewDockCommands: () => <p>commands</p> };
});

vi.mock('next/navigation', () => ({ usePathname: () => '/workshop' }));

it('loads the collapsed dock’s command bar only once it has an adjustment to act on', async () => {
  const dock = (undoDepth: number) => (
    <PreviewPanelContent
      expanded={false}
      onExpandedChange={vi.fn()}
      onViewRequest={vi.fn()}
      preview={createPreviewContextFixture({ undoDepth })}
      viewRequest={null}
    />
  );
  const { rerender } = render(dock(0), { wrapper: ToastProvider });
  await act(async () => { await vi.dynamicImportSettled(); });
  expect(commandsLoaded).not.toHaveBeenCalled();

  rerender(dock(1));
  expect(await screen.findByText('commands')).toBeInTheDocument();
});
