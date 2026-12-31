/** @vitest-environment jsdom */

import '@testing-library/jest-dom/vitest';
import { translate } from '@daoyuan/i18n/core';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { DropdownMenuItem } from './dropdown-menu';
import { ListRowMenu, ListRowMenuCopy } from './list-controls';
import { uiMessages } from './ui-messages';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('ListRowMenu', () => {
  const writeText = vi.fn<(text: string) => Promise<void>>();

  beforeEach(() => {
    writeText.mockReset();
    Object.defineProperty(navigator, 'clipboard', { configurable: true, value: { writeText } });
  });

  afterEach(() => {
    Reflect.deleteProperty(navigator, 'clipboard');
  });

  async function copyFromMenu() {
    render(
      <ListRowMenu label="More for Snow">
        <ListRowMenuCopy label="Copy package ID" operation="test-copy" value="dlc:daoyuan.snow" />
      </ListRowMenu>,
    );
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More for Snow' }), { button: 0, ctrlKey: false });
    const menu = await screen.findByRole('menu');
    fireEvent.click(within(menu).getByRole('menuitem', { name: 'Copy package ID' }));
    await within(menu).findByRole('status');
    return menu;
  }

  it('copies the row ID and confirms it in the open menu', async () => {
    writeText.mockResolvedValue(undefined);

    const menu = await copyFromMenu();

    expect(writeText).toHaveBeenCalledWith('dlc:daoyuan.snow');
    expect(within(menu).getByRole('status')).toHaveTextContent(translate(uiMessages, 'en', 'copied'));
  });

  it('shows the ID for manual copying when the clipboard refuses it', async () => {
    writeText.mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const menu = await copyFromMenu();

    expect(within(menu).getByRole('status')).toHaveTextContent('dlc:daoyuan.snow');
  });

  it('closes when the page pauses its rows', async () => {
    const row = (disabled: boolean) => (
      <ListRowMenu disabled={disabled} label="More for Snow">
        <DropdownMenuItem>Retract</DropdownMenuItem>
      </ListRowMenu>
    );
    const view = render(row(false));
    fireEvent.pointerDown(screen.getByRole('button', { name: 'More for Snow' }), { button: 0, ctrlKey: false });
    await screen.findByRole('menuitem', { name: 'Retract' });

    view.rerender(row(true));

    await waitFor(() => expect(screen.queryByRole('menuitem')).not.toBeInTheDocument());
    expect(screen.getByRole('button', { name: 'More for Snow' })).toBeDisabled();
  });
});
