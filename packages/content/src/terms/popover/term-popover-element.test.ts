import { within } from '@testing-library/react';
import {
  DAO_TERM_POPOVER_CHANGE_EVENT,
  DAO_TERM_POPOVER_CLOSE_EVENT,
  DAO_TERM_POPOVER_OPEN_EVENT,
  registerDaoTermPopoverElement,
  type DaoTermPopoverElement,
  type TermPopoverRecord,
} from '@daoyuan/content/terms/popover';
import { shouldDeferModalEscapeToOverlay } from '@daoyuan/modal/escape';
import { beforeEach, describe, expect, it, vi } from 'vitest';

function record(overrides: Partial<TermPopoverRecord> & Pick<TermPopoverRecord, 'id' | 'kind' | 'title' | 'href'>): TermPopoverRecord {
  return {
    badgeLabel: overrides.kind === 'character' ? 'Character' : 'Lore',
    ...overrides,
  };
}

function configuredPopover() {
  registerDaoTermPopoverElement();
  const anchor = document.createElement('button');
  anchor.textContent = '东极青木域';
  document.body.append(anchor);

  const popover = document.createElement('dao-term-popover') as DaoTermPopoverElement;
  document.body.append(popover);
  popover.configure({
    anchor,
    actionLabel: 'Open entry',
    records: {
      primary: record({
        id: 'lore:地点:89',
        kind: 'lore',
        title: '东极青木域',
        href: '/v52/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
        summary: '地点 · 青木灵气汇聚之地',
        badgeLabel: 'Lore - Location',
      }),
      alternatives: [
        record({
          id: 'character:苏琉璃',
          kind: 'character',
          title: '苏琉璃',
          href: '/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83',
          summary: '青木域修士，擅长阵法。',
          badgeLabel: 'Character',
        }),
      ],
    },
  });

  return { anchor, popover, ui: within(popover.shadowRoot as unknown as HTMLElement) };
}

describe('dao-term-popover element', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders the primary record, switches alternatives, and opens the selected record', () => {
    const { popover, ui } = configuredPopover();
    const opened: TermPopoverRecord[] = [];
    popover.addEventListener(DAO_TERM_POPOVER_OPEN_EVENT, (event) => {
      opened.push((event as CustomEvent<{ record: TermPopoverRecord }>).detail.record);
    });

    expect(ui.getByRole('dialog', { name: '东极青木域' })).toBeInTheDocument();
    expect(ui.getByText('地点 · 青木灵气汇聚之地')).toBeInTheDocument();
    expect(ui.getByRole('button', { name: /东极青木域/ })).toHaveAttribute('aria-current', 'true');
    expect(ui.getByRole('button', { name: /苏琉璃/ })).toHaveAttribute('aria-current', 'false');

    ui.getByRole('button', { name: /苏琉璃/ }).click();

    expect(ui.getByRole('dialog', { name: '苏琉璃' })).toBeInTheDocument();
    expect(ui.getByText('青木域修士，擅长阵法。')).toBeInTheDocument();
    expect(ui.getByRole('button', { name: /苏琉璃/ })).toHaveAttribute('aria-current', 'true');
    ui.getByRole('button', { name: 'Open entry' }).click();
    expect(opened).toEqual([expect.objectContaining({
      id: 'character:苏琉璃',
      href: '/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83',
    })]);
  });

  it('renders the authored source attribution', () => {
    const { popover, anchor, ui } = configuredPopover();
    popover.configure({
      anchor,
      actionLabel: 'Open entry',
      records: {
        primary: record({
          id: 'workshop:character:雪女',
          kind: 'character',
          title: '雪女',
          href: '/workshop/packages/snow',
          badgeLabel: 'Workshop · Character',
          summary: '——「雪境奇谭」',
          summaryKind: 'attribution',
        }),
        alternatives: [],
      },
    });

    expect(ui.getByText('——「雪境奇谭」')).toBeVisible();
  });

  it('dispatches change and close events, then restores focus to the anchor', () => {
    const { anchor, popover, ui } = configuredPopover();
    const changed: TermPopoverRecord[] = [];
    const closed = vi.fn();
    popover.addEventListener(DAO_TERM_POPOVER_CHANGE_EVENT, (event) => {
      changed.push((event as CustomEvent<{ record: TermPopoverRecord }>).detail.record);
    });
    popover.addEventListener(DAO_TERM_POPOVER_CLOSE_EVENT, closed);

    ui.getByRole('button', { name: /苏琉璃/ }).click();
    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(changed.map((item) => item.id)).toEqual(['character:苏琉璃']);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(anchor);
    expect(document.querySelector('dao-term-popover')).toBeNull();
  });

  it('keeps keyboard focus on a chosen alternative after it re-renders', () => {
    const { popover, ui } = configuredPopover();
    ui.getByRole('button', { name: /苏琉璃/ }).focus();
    ui.getByRole('button', { name: /苏琉璃/ }).click();

    const chosen = ui.getByRole('button', { name: /苏琉璃/ });
    expect(chosen).toHaveAttribute('aria-current', 'true');
    expect(popover.shadowRoot?.activeElement).toBe(chosen);
  });

  it('does not steal focus on open and closes on outside pointerdown', () => {
    const { anchor, popover } = configuredPopover();
    anchor.focus();

    expect(document.activeElement).toBe(anchor);

    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true }));

    expect(document.activeElement).toBe(anchor);
    expect(document.querySelector('dao-term-popover')).toBeNull();
    expect(popover.isConnected).toBe(false);
  });

  it('reports only mount-owned open popovers for modal Escape gating', () => {
    expect(shouldDeferModalEscapeToOverlay({ defaultPrevented: false })).toBe(false);
    expect(shouldDeferModalEscapeToOverlay({ defaultPrevented: true })).toBe(true);

    // Bare orphan tag without open-state attribute must not swallow Escape.
    const orphan = document.createElement('dao-term-popover');
    document.body.append(orphan);
    expect(shouldDeferModalEscapeToOverlay({ defaultPrevented: false })).toBe(false);
    orphan.remove();

    const { popover } = configuredPopover();
    expect(shouldDeferModalEscapeToOverlay({ defaultPrevented: false })).toBe(true);

    popover.remove();
    expect(shouldDeferModalEscapeToOverlay({ defaultPrevented: false })).toBe(false);
  });

  it('repositions once per animation frame however many scroll events arrive', () => {
    const frames: FrameRequestCallback[] = [];
    let frameId = 0;
    const request = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((callback) => {
      frames.push(callback);
      frameId += 1;
      return frameId;
    });
    const cancel = vi.spyOn(window, 'cancelAnimationFrame').mockImplementation(() => undefined);
    try {
      const { anchor, popover } = configuredPopover();
      const measure = vi.spyOn(anchor, 'getBoundingClientRect');

      for (let index = 0; index < 3; index += 1) document.body.dispatchEvent(new Event('scroll'));
      window.dispatchEvent(new Event('resize'));

      expect(measure).not.toHaveBeenCalled();
      expect(frames).toHaveLength(1);
      frames.shift()!(0);
      expect(measure).toHaveBeenCalledTimes(1);

      document.body.dispatchEvent(new Event('scroll'));
      popover.remove();
      expect(cancel).toHaveBeenCalledWith(2);
    } finally {
      request.mockRestore();
      cancel.mockRestore();
    }
  });
});
