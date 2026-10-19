import {
  DAO_TERM_POPOVER_CLOSE_EVENT,
  mountTermPopover,
  removeMountedTermPopovers,
  registerDaoTermPopoverElement,
  type TermPopoverRecord,
} from '@daoyuan/catalog/terms/popover';
import { within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

function record(overrides: Partial<TermPopoverRecord> & Pick<TermPopoverRecord, 'id' | 'title'>): TermPopoverRecord {
  return {
    kind: 'character',
    href: '/v52/characters/x',
    badgeLabel: 'Character',
    ...overrides,
  };
}

describe('TermPopoverHost removeMountedTermPopovers', () => {
  it('dispatches close before detach so remount teardown listeners run', () => {
    registerDaoTermPopoverElement();
    const anchor = document.createElement('button');
    document.body.append(anchor);

    const onClose = vi.fn();
    const closeListener = vi.fn();
    document.addEventListener(DAO_TERM_POPOVER_CLOSE_EVENT, closeListener);

    const popover = mountTermPopover({
      anchor,
      actionLabel: 'Open',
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

  it('mounts with the configured theme so the first paint is already themed', () => {
    registerDaoTermPopoverElement();
    const anchor = document.createElement('button');
    document.body.append(anchor);

    const popover = mountTermPopover({
      anchor,
      actionLabel: 'Open',
      theme: 'light',
      records: {
        primary: record({ id: 'character:a', title: 'A' }),
        alternatives: [],
      },
    });

    expect(popover.getAttribute('data-theme')).toBe('light');

    removeMountedTermPopovers(document);
    anchor.remove();
  });

  it('remount via mountTermPopover tears down the previous popover with close', () => {
    registerDaoTermPopoverElement();
    const anchor = document.createElement('button');
    document.body.append(anchor);

    const firstClose = vi.fn();
    mountTermPopover({
      anchor,
      actionLabel: 'Open',
      records: {
        primary: record({ id: 'character:a', title: 'A' }),
        alternatives: [],
      },
      onClose: firstClose,
    });

    const replacement = mountTermPopover({
      anchor,
      actionLabel: 'Open',
      records: {
        primary: record({ id: 'character:b', title: 'B' }),
        alternatives: [],
      },
    });

    expect(firstClose).toHaveBeenCalledTimes(1);
    expect(document.querySelectorAll('dao-term-popover')).toHaveLength(1);
    expect(within(replacement.shadowRoot as unknown as HTMLElement)
      .getByRole('dialog', { name: 'B' })).toBeInTheDocument();

    removeMountedTermPopovers(document);
    anchor.remove();
  });
});
