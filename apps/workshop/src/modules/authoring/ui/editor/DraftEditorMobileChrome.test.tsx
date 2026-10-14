/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { flushPendingUpdates } from '@daoyuan/config/testing/flush-pending-updates';
import {
  MobileShell,
  type MobileShellLinkComponentProps,
} from '@daoyuan/ui/mobile-shell';

import { editorSectionFromPathname } from '../routes';
import {
  DraftEditorProvider,
  DraftRevisionConflictError,
  useDraftSection,
} from '../state';
import { DraftEditorMobileChrome } from './DraftEditorMobileChrome';

const mockUsePathname = vi.hoisted(
  () => vi.fn(() => '/workshop/drafts/draft-1/basic'),
);
const mockPrefetch = vi.hoisted(() => vi.fn());
const mockPush = vi.hoisted(() => vi.fn());
const mockSave = vi.hoisted(() => vi.fn(
  async (_value: Readonly<{ text: string }>, _revision: number) => ({
    revision: 2,
    changed: true,
  }),
));

vi.mock('next/navigation', () => ({
  usePathname: () => mockUsePathname(),
  useRouter: () => ({ prefetch: mockPrefetch, push: mockPush }),
}));

function TestLink({ href, ...props }: MobileShellLinkComponentProps) {
  return <a href={href} {...props} />;
}

function EditableSectionProbe() {
  const controller = useDraftSection('basic', {
    revision: 1,
    value: { text: 'initial' },
  }, {
    load: async () => ({ revision: 1, value: { text: 'initial' } }),
    save: mockSave,
  });

  return (
    <button
      type="button"
      onClick={() => controller.update({ text: 'changed' })}
    >
      {"Modify draft"}</button>
  );
}

function renderChrome({ editable = false }: { editable?: boolean } = {}) {
  return render(
    <DraftEditorProvider draftId="draft-1" revision={1}>
      <MobileShell
        tabs={[]}
        brand="DaoYuan Workshop"
        title="Creation center"
        linkComponent={TestLink}
      >
        <DraftEditorMobileChrome
          draftId="draft-1"
          title="勇敢妞妞"
        />
        {editable ? <EditableSectionProbe /> : null}
      </MobileShell>
    </DraftEditorProvider>,
  );
}

async function openEditorMenu() {
  fireEvent.pointerDown(
    screen.getByRole('button', { name: "Open filters and settings" }),
    { button: 0, ctrlKey: false },
  );
  await flushPendingUpdates();
  return screen.getByRole('menu');
}

describe('DraftEditorMobileChrome', () => {
  beforeEach(() => {
    mockUsePathname.mockReturnValue('/workshop/drafts/draft-1/basic');
    mockPrefetch.mockClear();
    mockPush.mockClear();
    mockSave.mockReset();
    mockSave.mockResolvedValue({ revision: 2, changed: true });
  });

  it('registers draft identity, editor destinations, and the current section', async () => {
    renderChrome();

    await flushPendingUpdates();
    expect(screen.getByRole('heading', { name: /勇敢妞妞/ })).toBeInTheDocument();

    const menu = await openEditorMenu();
    expect(within(menu).getAllByRole('menuitem').map((item) => item.textContent))
      .toEqual([
        "Return to creation center",
        "Basic information",
        "Content entries",
        "Opening presets",
        'README',
        "Images and styles",
        "Dependencies and conflicts",
        "Versions and submission",
      ]);
    expect(within(menu).getByRole('menuitem', { name: "Basic information, current section" }))
      .toBeInTheDocument();

    fireEvent.click(within(menu).getByRole('menuitem', { name: 'README' }));
    await flushPendingUpdates();
    expect(mockPrefetch).toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');
    expect(mockPush).toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');
  });

  it('waits for pending edits to save before leaving the editor', async () => {
    let finishSave: ((result: { revision: number; changed: boolean }) => void) | undefined;
    mockSave.mockImplementationOnce(() => new Promise((resolve) => {
      finishSave = resolve;
    }));
    renderChrome({ editable: true });
    await flushPendingUpdates();

    fireEvent.click(screen.getByRole('button', { name: "Modify draft" }));
    const menu = await openEditorMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: "Return to creation center" }));
    await flushPendingUpdates();

    expect(mockSave).toHaveBeenCalledOnce();
    expect(mockPush).not.toHaveBeenCalledWith('/workshop/dashboard');

    await act(async () => finishSave?.({ revision: 2, changed: true }));
    await flushPendingUpdates();
    expect(mockPrefetch).toHaveBeenCalledWith('/workshop/dashboard');
    expect(mockPush).toHaveBeenCalledWith('/workshop/dashboard');
  });

  it('waits for pending edits before switching editor sections', async () => {
    let finishSave: ((result: { revision: number; changed: boolean }) => void) | undefined;
    mockSave.mockImplementationOnce(() => new Promise((resolve) => {
      finishSave = resolve;
    }));
    renderChrome({ editable: true });
    await flushPendingUpdates();

    fireEvent.click(screen.getByRole('button', { name: "Modify draft" }));
    const menu = await openEditorMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'README' }));
    await flushPendingUpdates();

    expect(mockSave).toHaveBeenCalledOnce();
    expect(mockPrefetch).not.toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');
    expect(mockPush).not.toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');

    await act(async () => finishSave?.({ revision: 2, changed: true }));
    await flushPendingUpdates();

    expect(mockPrefetch).toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');
    expect(mockPush).toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');
  });

  it('keeps a conflicted draft in place when leaving from the mobile menu', async () => {
    mockSave.mockRejectedValueOnce(new DraftRevisionConflictError());
    renderChrome({ editable: true });
    await flushPendingUpdates();

    fireEvent.click(screen.getByRole('button', { name: "Modify draft" }));
    const menu = await openEditorMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: "Return to creation center" }));
    await flushPendingUpdates();

    expect(mockPush).not.toHaveBeenCalledWith('/workshop/dashboard');
    const retryMenu = await openEditorMenu();
    fireEvent.click(within(retryMenu).getByRole('menuitem', { name: "Return to creation center" }));
    await flushPendingUpdates();
    expect(screen.getByRole('dialog', { name: "Version conflict" })).toBeVisible();
  });

  it('keeps the current section in place when saving fails', async () => {
    mockSave.mockRejectedValueOnce(new Error('save unavailable'));
    renderChrome({ editable: true });
    await flushPendingUpdates();

    fireEvent.click(screen.getByRole('button', { name: "Modify draft" }));
    const menu = await openEditorMenu();
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'README' }));
    await flushPendingUpdates();

    expect(mockPrefetch).not.toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');
    expect(mockPush).not.toHaveBeenCalledWith('/workshop/drafts/draft-1/readme');
    const retryMenu = await openEditorMenu();
    expect(within(retryMenu).getByRole('menuitem', { name: "Basic information, current section" }))
      .toBeVisible();
  });

  it('resolves known sections and fails closed to basic for an unknown draft suffix', () => {
    expect(editorSectionFromPathname('/workshop/drafts/draft-1/release').id)
      .toBe('release');
    expect(editorSectionFromPathname('/workshop/drafts/draft-1/unknown').id)
      .toBe('basic');
  });
});
