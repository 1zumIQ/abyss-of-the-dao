import { describe, expect, it, jest } from '@jest/globals';
import {
  DAO_TERM_POPOVER_CLOSE_EVENT,
  registerDaoTermPopoverElement,
  type DaoTermPopoverElement,
  type TermPopoverRecord,
} from './term-popover-element';
import { mountTermPopover, removeMountedTermPopovers } from './TermPopoverHost';

function record(overrides: Partial<TermPopoverRecord> & Pick<TermPopoverRecord, 'id' | 'title'>): TermPopoverRecord {
  return {
    kind: 'character',
    href: '/v52/characters/x',
    badgeLabel: '角色',
    ...overrides,
  };
}

describe('TermPopoverHost removeMountedTermPopovers', () => {
  it('dispatches close before detach so remount teardown listeners run', () => {
    registerDaoTermPopoverElement();
    const anchor = document.createElement('button');
    document.body.append(anchor);

    const onClose = jest.fn();
    const closeListener = jest.fn();
    document.addEventListener(DAO_TERM_POPOVER_CLOSE_EVENT, closeListener);

    const popover = mountTermPopover({
      anchor,
      actionLabel: '打开',
      records: {
        primary: record({ id: 'character:a', title: 'A' }),
        alternatives: [],
      },
      onClose,
    });
    expect(popover.isConnected).toBe(true);

    removeMountedTermPopovers(document);

    expect(closeListener).toHaveBeenCalled();
    expect(onClose).toHaveBeenCalledWith(popover);
    expect(popover.isConnected).toBe(false);
    expect(document.querySelector('dao-term-popover')).toBeNull();

    document.removeEventListener(DAO_TERM_POPOVER_CLOSE_EVENT, closeListener);
    anchor.remove();
  });

  it('remount via mountTermPopover tears down the previous popover with close', () => {
    registerDaoTermPopoverElement();
    const anchor = document.createElement('button');
    document.body.append(anchor);

    const firstClose = jest.fn();
    mountTermPopover({
      anchor,
      actionLabel: '打开',
      records: {
        primary: record({ id: 'character:a', title: 'A' }),
        alternatives: [],
      },
      onClose: firstClose,
    });

    mountTermPopover({
      anchor,
      actionLabel: '打开',
      records: {
        primary: record({ id: 'character:b', title: 'B' }),
        alternatives: [],
      },
    });

    expect(firstClose).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('dao-term-popover')).toHaveLength(1);
    expect(
      (document.querySelector('dao-term-popover') as DaoTermPopoverElement)
        .shadowRoot
        ?.textContent,
    ).toContain('B');

    removeMountedTermPopovers(document);
    anchor.remove();
  });
});
