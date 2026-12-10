/** @vitest-environment jsdom */

import { translate } from '@daoyuan/i18n/core';
import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EffectRunnerProvider } from '@daoyuan/effect-kit/react';
import { makeTestRunner, type TestRunner } from '@daoyuan/effect-kit/testing';
import { packageGovernanceRoute } from '@daoyuan/workshop-administration/routes';

import {
  AdministrationRowMenu,
  AdministrationRowMenuCopy,
  AdministrationSearchField,
  useAdministrationSearch,
} from './administration-list';
import { messages } from './shared-messages';

const COPIED = translate(messages, 'en', 'administrationlist.copied');

const router = vi.hoisted(() => ({ replace: vi.fn(), push: vi.fn(), prefetch: vi.fn() }));

vi.mock('next/navigation', () => ({ useRouter: () => router }));

function SearchHarness({ value }: Readonly<{ value: string }>) {
  const search = useAdministrationSearch({
    hrefFor: (text) => packageGovernanceRoute({ packageType: 'mod', search: text }),
    label: 'Search works',
    placeholder: 'Search title, publisher or package ID',
    value,
  });
  return <AdministrationSearchField search={search} />;
}

describe('administration list search', () => {
  let test: TestRunner;
  const search = (value: string) => (
    <EffectRunnerProvider runner={test.runner}><SearchHarness value={value} /></EffectRunnerProvider>
  );

  beforeEach(() => {
    test = makeTestRunner();
    router.replace.mockClear();
  });

  afterEach(() => test.dispose());

  it('commits the normalized search to the URL once typing pauses, on the first page', async () => {
    render(search(''));
    const field = screen.getByRole('searchbox', { name: 'Search works' });

    fireEvent.change(field, { target: { value: ' 青' } });
    await act(() => test.advance('200 millis'));
    fireEvent.change(field, { target: { value: ' 青云 ' } });
    await act(() => test.advance('299 millis'));
    expect(router.replace).not.toHaveBeenCalled();
    await act(() => test.advance('1 millis'));

    expect(router.replace).toHaveBeenCalledTimes(1);
    expect(router.replace).toHaveBeenCalledWith(
      '/workshop/admin/packages?q=%E9%9D%92%E4%BA%91&packageType=mod',
      { scroll: false },
    );
  });

  it('keeps text composed with an input method local while it is composed', async () => {
    render(search(''));
    const field = screen.getByRole('searchbox', { name: 'Search works' });

    fireEvent.compositionStart(field);
    fireEvent.change(field, { target: { value: 'qing' } });
    await act(() => test.advance('1 second'));

    expect(field).toHaveValue('qing');
    expect(router.replace).not.toHaveBeenCalled();
  });

  it('commits composed text once the input method commits it', async () => {
    render(search(''));
    const field = screen.getByRole('searchbox', { name: 'Search works' });
    fireEvent.compositionStart(field);
    fireEvent.change(field, { target: { value: 'qing' } });

    fireEvent.change(field, { target: { value: '青' } });
    fireEvent.compositionEnd(field);
    await act(() => test.advance('300 millis'));

    expect(router.replace).toHaveBeenCalledWith(
      '/workshop/admin/packages?q=%E9%9D%92&packageType=mod',
      { scroll: false },
    );
  });

  it('keeps typing that follows its own commit when the URL catches up', async () => {
    const view = render(search(''));
    const field = screen.getByRole('searchbox', { name: 'Search works' });
    fireEvent.change(field, { target: { value: 'snow' } });
    await act(() => test.advance('300 millis'));
    fireEvent.change(field, { target: { value: 'snow p' } });

    view.rerender(search('snow'));

    expect(field).toHaveValue('snow p');
  });

  it('takes a search the URL gains elsewhere and drops the pending commit', async () => {
    const view = render(search(''));
    const field = screen.getByRole('searchbox', { name: 'Search works' });
    fireEvent.change(field, { target: { value: 'snow' } });
    await act(() => test.advance('300 millis'));
    fireEvent.change(field, { target: { value: 'snow p' } });
    view.rerender(search('snow'));

    view.rerender(search(''));
    await act(() => test.advance('300 millis'));

    expect(field).toHaveValue('');
    expect(router.replace).toHaveBeenCalledTimes(1);
  });

  it('focuses the field on /', () => {
    render(search(''));

    fireEvent.keyDown(document.body, { key: '/' });

    expect(screen.getByRole('searchbox', { name: 'Search works' })).toHaveFocus();
  });

  it('leaves / to a reader typing elsewhere', () => {
    render(<><input aria-label="Reason" />{search('')}</>);
    const other = screen.getByRole('textbox', { name: 'Reason' });
    other.focus();

    fireEvent.keyDown(other, { key: '/' });

    expect(other).toHaveFocus();
  });
});

describe('administration row menu', () => {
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
      <AdministrationRowMenu label="More for Snow">
        <AdministrationRowMenuCopy label="Copy package ID" operation="test-copy" value="dlc:daoyuan.snow" />
      </AdministrationRowMenu>,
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
    expect(within(menu).getByRole('status')).toHaveTextContent(COPIED);
  });

  it('shows the ID for manual copying when the clipboard refuses it', async () => {
    writeText.mockRejectedValue(Object.assign(new Error('denied'), { name: 'NotAllowedError' }));
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);

    const menu = await copyFromMenu();

    expect(within(menu).getByRole('status')).toHaveTextContent('dlc:daoyuan.snow');
  });
});
