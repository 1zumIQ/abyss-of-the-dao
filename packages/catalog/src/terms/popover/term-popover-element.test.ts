import {
  DAO_TERM_POPOVER_CHANGE_EVENT,
  DAO_TERM_POPOVER_CLOSE_EVENT,
  DAO_TERM_POPOVER_OPEN_STATE_ATTRIBUTE,
  hasMountedTermPopoverOverlay,
  registerDaoTermPopoverElement,
  shouldDeferModalEscapeToOverlay,
  type DaoTermPopoverElement,
  type TermPopoverRecord,
} from '@daoyuan/catalog/terms/popover';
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
    actionLabel: '打开词条',
    records: {
      primary: record({
        id: 'lore:地点:89',
        kind: 'lore',
        title: '东极青木域',
        href: '/v52/lore/%E5%9C%B0%E7%82%B9/89-%E4%B8%9C%E6%9E%81%E9%9D%92%E6%9C%A8%E5%9F%9F',
        summary: '地点 · 青木灵气汇聚之地',
        badgeLabel: '设定 - 地点',
      }),
      alternatives: [
        record({
          id: 'character:苏琉璃',
          kind: 'character',
          title: '苏琉璃',
          href: '/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83',
          summary: '青木域修士，擅长阵法。',
          badgeLabel: '角色',
        }),
      ],
    },
  });

  return { anchor, popover };
}

describe('dao-term-popover element', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  it('renders a configured primary record and switches alternatives without navigating', () => {
    const { popover } = configuredPopover();
    const root = popover.shadowRoot;

    expect(root?.querySelector('[data-term-popover-title]')?.textContent).toBe('东极青木域');
    expect(root?.querySelector('[data-kind-badge]')?.textContent).toBe('设定 - 地点');
    expect(root?.querySelector('[data-term-popover-summary]')?.textContent).toBe('地点 · 青木灵气汇聚之地');
    expect(root?.querySelector<HTMLButtonElement>('[data-open-record]')?.textContent).toBe('打开词条');

    const relatedButtons = Array.from(root?.querySelectorAll<HTMLButtonElement>('[data-alternative-id]') ?? []);
    expect(relatedButtons.map((button) => button.dataset.kind)).toEqual(['lore', 'character']);
    expect(relatedButtons.map((button) => button.getAttribute('aria-current'))).toEqual(['true', 'false']);

    root?.querySelector<HTMLButtonElement>('[data-alternative-id="character:苏琉璃"]')?.click();

    expect(root?.querySelector('[data-term-popover-title]')?.textContent).toBe('苏琉璃');
    expect(root?.querySelector('[data-kind-badge]')?.textContent).toBe('角色');
    expect(root?.querySelector('[data-term-popover-summary]')?.textContent).toBe('青木域修士，擅长阵法。');
  });

  it('uses compact related chips with type-specific project colors', () => {
    const { popover } = configuredPopover();
    const root = popover.shadowRoot;
    const styles = root?.querySelector('style')?.textContent ?? '';
    const relatedList = root?.querySelector('.c-term-popover__related-list');
    const relatedButtons = Array.from(root?.querySelectorAll<HTMLButtonElement>('[data-alternative-id]') ?? []);

    expect(root?.querySelector('[data-kind-badge]')?.getAttribute('data-kind')).toBe('lore');
    expect(relatedList).not.toBeNull();
    expect(relatedButtons.map((button) => button.dataset.kind)).toEqual(['lore', 'character']);
    expect(styles).toContain('--dao-popover-gold: #e4c878;');
    expect(styles).toContain('--dao-popover-lore: #9ed8cf;');
    expect(styles).toMatch(/\.c-term-popover__related-list\s*{[^}]*display:\s*flex;[^}]*flex-wrap:\s*wrap;/s);
    expect(styles).toMatch(/\.c-term-popover__related-button\s*{[^}]*border-radius:\s*999rem;/s);
    expect(styles).toContain('.c-term-popover__related-button[data-kind="character"]');
    expect(styles).toContain(":host([data-theme='light'])");
    expect(styles).toContain('outline-color: var(--dao-popover-related-color);');
  });

  it('renders source attribution separately from an ordinary summary', () => {
    const { popover, anchor } = configuredPopover();
    popover.configure({
      anchor,
      actionLabel: '打开词条',
      records: {
        primary: record({
          id: 'workshop:character:雪女',
          kind: 'character',
          title: '雪女',
          href: '/workshop/packages/snow',
          badgeLabel: 'Workshop · 角色',
          summary: '——「雪境奇谭」',
          summaryKind: 'attribution',
        }),
        alternatives: [],
      },
    });

    const attribution = popover.shadowRoot?.querySelector('cite');
    expect(attribution?.textContent).toBe('——「雪境奇谭」');
    expect(popover.shadowRoot?.querySelector('[data-term-popover-summary]'))
      .toBeNull();
  });

  it('writes the configured theme before the first render so no dark flash occurs', () => {
    const { popover } = configuredPopover();
    popover.configure({
      anchor: document.createElement('button'),
      actionLabel: '打开词条',
      theme: 'light',
      records: {
        primary: record({
          id: 'character:苏琉璃',
          kind: 'character',
          title: '苏琉璃',
          href: '/v52/characters/%E8%8B%8F%E7%90%89%E7%92%83',
          badgeLabel: '角色',
        }),
        alternatives: [],
      },
    });

    expect(popover.getAttribute('data-theme')).toBe('light');
  });

  it('dispatches open events with the current selected record', () => {
    const { popover } = configuredPopover();
    const opened: TermPopoverRecord[] = [];
    popover.addEventListener('dao-term-popover-open', (event) => {
      opened.push((event as CustomEvent<{ record: TermPopoverRecord }>).detail.record);
    });

    popover.shadowRoot
      ?.querySelector<HTMLButtonElement>('[data-alternative-id="character:苏琉璃"]')
      ?.click();
    popover.shadowRoot?.querySelector<HTMLButtonElement>('[data-open-record]')?.click();

    expect(opened.map((item) => item.id)).toEqual(['character:苏琉璃']);
  });

  it('dispatches change and close events, then restores focus to the anchor', () => {
    const { anchor, popover } = configuredPopover();
    const changed: TermPopoverRecord[] = [];
    const closed = vi.fn();
    popover.addEventListener(DAO_TERM_POPOVER_CHANGE_EVENT, (event) => {
      changed.push((event as CustomEvent<{ record: TermPopoverRecord }>).detail.record);
    });
    popover.addEventListener(DAO_TERM_POPOVER_CLOSE_EVENT, closed);

    popover.shadowRoot
      ?.querySelector<HTMLButtonElement>('[data-alternative-id="character:苏琉璃"]')
      ?.click();
    popover.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }));

    expect(changed.map((item) => item.id)).toEqual(['character:苏琉璃']);
    expect(closed).toHaveBeenCalledTimes(1);
    expect(document.activeElement).toBe(anchor);
    expect(document.querySelector('dao-term-popover')).toBeNull();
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
    expect(hasMountedTermPopoverOverlay()).toBe(false);
    expect(shouldDeferModalEscapeToOverlay({ defaultPrevented: false })).toBe(false);
    expect(shouldDeferModalEscapeToOverlay({ defaultPrevented: true })).toBe(true);

    // Bare orphan tag without open-state attribute must not swallow Escape.
    const orphan = document.createElement('dao-term-popover');
    document.body.append(orphan);
    expect(hasMountedTermPopoverOverlay()).toBe(false);
    expect(shouldDeferModalEscapeToOverlay({ defaultPrevented: false })).toBe(false);
    orphan.remove();

    const { popover } = configuredPopover();
    expect(popover.getAttribute(DAO_TERM_POPOVER_OPEN_STATE_ATTRIBUTE)).toBe('true');
    expect(hasMountedTermPopoverOverlay()).toBe(true);
    expect(shouldDeferModalEscapeToOverlay({ defaultPrevented: false })).toBe(true);

    popover.remove();
    expect(hasMountedTermPopoverOverlay()).toBe(false);
  });
});
