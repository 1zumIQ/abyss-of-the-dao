'use client';

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from 'react';
import { createPortal } from 'react-dom';
import { Heart } from 'lucide-react';
import {
  type ApplauseDisplayValue,
} from '@daoyuan/applause/client/display';
import type { ApplauseQuotaSnapshot } from '@daoyuan/applause/client/quota';
import {
  ApplauseRankBadge,
  type ApplauseRankBadgeVisual,
} from '@daoyuan/applause/rank-badge';
import { ApplauseQuotaRing } from './ApplauseQuotaRing';

export type ApplauseCountDirection = 'up' | 'down' | 'none';

export type ApplauseCountTransition = {
  direction: ApplauseCountDirection;
  from: ApplauseDisplayValue;
  revision: number;
  to: ApplauseDisplayValue;
};

type PositionedStyle = CSSProperties & {
  '--applause-count-arrow-inline'?: string;
};

type NumberStyle = CSSProperties & {
  '--applause-count-inline-size': string;
};

type CharacterSlot = {
  current?: string;
  previous?: string;
  rightIndex: number;
};

function countCharacters(text: string): NumberStyle {
  let digits = 0;
  let separators = 0;
  let symbols = 0;
  for (const character of text) {
    if (/\d/.test(character)) digits += 1;
    else if (character === ',' || character === '.') separators += 1;
    else symbols += 1;
  }
  return {
    '--applause-count-inline-size': `${Math.max(0.62, digits * 0.62 + separators * 0.34 + symbols * 0.72)}em`,
  };
}

function alignCharacters(previousText: string, currentText: string): CharacterSlot[] {
  const previousPrefix = previousText.startsWith('+') ? '+' : undefined;
  const currentPrefix = currentText.startsWith('+') ? '+' : undefined;
  const previous = Array.from(previousPrefix ? previousText.slice(1) : previousText);
  const current = Array.from(currentPrefix ? currentText.slice(1) : currentText);
  const length = Math.max(previous.length, current.length);
  const aligned = Array.from({ length }, (_, index) => ({
    previous: previous[index - (length - previous.length)],
    current: current[index - (length - current.length)],
    rightIndex: length - index - 1,
  }));
  return previousPrefix || currentPrefix
    ? [{ previous: previousPrefix, current: currentPrefix, rightIndex: -1 }, ...aligned]
    : aligned;
}

function slotKind(previous: string | undefined, current: string | undefined): 'digit' | 'separator' | 'symbol' {
  if ((previous && /\d/.test(previous)) || (current && /\d/.test(current))) return 'digit';
  if (previous === ',' || previous === '.' || current === ',' || current === '.') return 'separator';
  return 'symbol';
}

function AnimatedNumber({
  continuous,
  transition,
}: {
  continuous: boolean;
  transition: ApplauseCountTransition;
}) {
  const slots = alignCharacters(transition.from.text, transition.to.text);
  const canRoll = transition.direction !== 'none'
    && transition.from.numericValue !== undefined
    && transition.to.numericValue !== undefined;

  return (
    <span
      className="c-applause-count-popover__number"
      data-continuous={continuous ? 'true' : 'false'}
      style={countCharacters(transition.to.text)}
    >
      <span className="c-applause-count-popover__number-track">
        {slots.map(({ current, previous, rightIndex }) => {
          const kind = slotKind(previous, current);
          const changed = current !== previous;
          const rollDigit = canRoll && changed && kind === 'digit';
          const crossfade = changed && !rollDigit;
          return (
            <span
              key={`${rightIndex}:${kind}:${changed ? transition.revision : 'stable'}`}
              className={`c-applause-count-popover__slot c-applause-count-popover__slot--${kind}`}
              data-direction={transition.direction}
              data-transition={rollDigit ? 'roll' : crossfade ? 'fade' : 'static'}
            >
              {(rollDigit || crossfade) && previous ? (
                <span className="c-applause-count-popover__glyph c-applause-count-popover__glyph--previous">
                  {previous}
                </span>
              ) : null}
              {current ? (
                <span className="c-applause-count-popover__glyph c-applause-count-popover__glyph--current">
                  {current}
                </span>
              ) : null}
            </span>
          );
        })}
      </span>
    </span>
  );
}

/** How long a closing count stays mounted; its style carries it to its exit animation. */
export const APPLAUSE_COUNT_EXIT_MS = 100;
const EXIT_TIMING = { '--applause-count-exit': `${APPLAUSE_COUNT_EXIT_MS}ms` } as CSSProperties;

export function ApplauseCountPopover({
  continuous,
  open,
  ownerId,
  quota,
  rendered,
  triggerRef,
  transition,
  rankBadgeVisual,
  onQuotaSnapshot,
  onRequestClose,
}: {
  continuous: boolean;
  open: boolean;
  ownerId: string;
  quota: ApplauseQuotaSnapshot;
  rendered: boolean;
  triggerRef: RefObject<HTMLButtonElement | null>;
  transition: ApplauseCountTransition;
  rankBadgeVisual: ApplauseRankBadgeVisual;
  onQuotaSnapshot: (quota: ApplauseQuotaSnapshot, changed: boolean) => void;
  onRequestClose: () => void;
}) {
  const previousQuotaRef = useRef<ApplauseQuotaSnapshot | undefined>(undefined);
  const [portalRoot, setPortalRoot] = useState<HTMLElement>();
  const [placement, setPlacement] = useState<'top' | 'bottom'>('top');
  const [position, setPosition] = useState<PositionedStyle>();
  const contentRef = useRef<HTMLDivElement>(null);

  useLayoutEffect(() => {
    const previous = previousQuotaRef.current;
    const changed = previous !== undefined && previous !== quota;
    previousQuotaRef.current = quota;
    onQuotaSnapshot(quota, changed);
  }, [onQuotaSnapshot, quota]);

  useLayoutEffect(() => {
    if (!open && !rendered) return;
    const trigger = triggerRef.current;
    setPortalRoot((trigger?.closest('.l-modal-wrapper') as HTMLElement | null) ?? document.body);
  }, [open, rendered, triggerRef]);

  const updatePosition = useCallback(() => {
    const trigger = triggerRef.current;
    const content = contentRef.current;
    if (!trigger || !content || !portalRoot) return;

    const triggerRect = trigger.getBoundingClientRect();
    const contentRect = content.getBoundingClientRect();
    const rootRem = Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16;
    const gutter = rootRem * 0.5;
    const offset = rootRem * 0.625;
    const width = content.offsetWidth || contentRect.width || rootRem * 6;
    const height = content.offsetHeight || contentRect.height || rootRem * 2.5;
    const viewport = window.visualViewport;
    const viewportLeft = viewport?.offsetLeft ?? 0;
    const viewportTop = viewport?.offsetTop ?? 0;
    const viewportRight = viewportLeft + (viewport?.width ?? window.innerWidth);
    const viewportBottom = viewportTop + (viewport?.height ?? window.innerHeight);
    const portalRect = portalRoot === document.body
      ? { left: viewportLeft, top: viewportTop, right: viewportRight, bottom: viewportBottom }
      : portalRoot.getBoundingClientRect();
    const boundaryLeft = Math.max(viewportLeft, portalRect.left) + gutter;
    const boundaryTop = Math.max(viewportTop, portalRect.top) + gutter;
    const boundaryRight = Math.min(viewportRight, portalRect.right) - gutter;
    const boundaryBottom = Math.min(viewportBottom, portalRect.bottom) - gutter;
    const maxLeft = Math.max(boundaryLeft, boundaryRight - width);
    const left = Math.max(
      boundaryLeft,
      Math.min(triggerRect.left + triggerRect.width / 2 - width / 2, maxLeft),
    );
    const above = triggerRect.top - height - offset;
    const below = triggerRect.bottom + offset;
    const nextPlacement = above >= boundaryTop || below + height > boundaryBottom ? 'top' : 'bottom';
    const top = nextPlacement === 'top'
      ? Math.max(boundaryTop, above)
      : Math.min(below, Math.max(boundaryTop, boundaryBottom - height));
    const arrowInline = Math.max(
      rootRem * 0.75,
      Math.min(triggerRect.left + triggerRect.width / 2 - left, width - rootRem * 0.75),
    );
    const rootOffsetLeft = portalRoot === document.body ? 0 : portalRect.left - portalRoot.scrollLeft;
    const rootOffsetTop = portalRoot === document.body ? 0 : portalRect.top - portalRoot.scrollTop;

    setPlacement(nextPlacement);
    setPosition({
      insetInlineStart: `${left - rootOffsetLeft}px`,
      insetBlockStart: `${top - rootOffsetTop}px`,
      '--applause-count-arrow-inline': `${arrowInline}px`,
    });
  }, [portalRoot, triggerRef]);

  useLayoutEffect(() => {
    if (!rendered || !portalRoot) return undefined;
    updatePosition();
    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(updatePosition);
    if (contentRef.current) observer?.observe(contentRef.current);
    if (triggerRef.current) observer?.observe(triggerRef.current);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    window.visualViewport?.addEventListener('resize', updatePosition);
    window.visualViewport?.addEventListener('scroll', updatePosition);
    return () => {
      observer?.disconnect();
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
      window.visualViewport?.removeEventListener('resize', updatePosition);
      window.visualViewport?.removeEventListener('scroll', updatePosition);
    };
  }, [portalRoot, rendered, triggerRef, transition.revision, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event: PointerEvent) => {
      if (event.composedPath().includes(triggerRef.current as EventTarget)) return;
      onRequestClose();
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      event.preventDefault();
      event.stopImmediatePropagation();
      onRequestClose();
    };
    document.addEventListener('pointerdown', onPointerDown, true);
    document.addEventListener('keydown', onKeyDown, true);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      document.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onRequestClose, open, triggerRef]);

  if (!rendered || !portalRoot) return null;

  const shouldPulse = transition.direction === 'up' && !continuous;
  return createPortal(
    <div
      ref={contentRef}
      id={`${ownerId}-count-popover`}
      className={`c-applause-count-popover${portalRoot === document.body ? '' : ' c-applause-count-popover--modal'}`}
      style={{ ...EXIT_TIMING, ...position }}
      data-placement={placement}
      data-state={open ? 'open' : 'closed'}
      data-current-value={transition.to.text}
      data-continuous={continuous ? 'true' : 'false'}
      data-applause-count-popover-open={open ? 'true' : 'false'}
      data-badge-pulse={shouldPulse ? 'true' : 'false'}
      aria-hidden="true"
    >
      <span
        key={shouldPulse ? `badge-${transition.revision}` : 'resting-badge'}
        className="c-applause-count-popover__badge"
        data-pulse={shouldPulse ? 'true' : 'false'}
        data-state={rankBadgeVisual.state}
      >
        <ApplauseRankBadge visual={rankBadgeVisual} size="1.75rem" compact />
      </span>
      <Heart
        key={shouldPulse ? transition.revision : 'resting-heart'}
        className="c-applause-count-popover__heart"
        data-pulse={shouldPulse ? 'true' : 'false'}
        fill="currentColor"
        aria-hidden="true"
      />
      <AnimatedNumber continuous={continuous} transition={transition} />
      <span className="c-applause-count-popover__divider" />
      <ApplauseQuotaRing quota={quota} />
    </div>,
    portalRoot,
  );
}
