'use client';
import { useCallback, useState, type KeyboardEvent, type MouseEvent } from 'react';

import { useTimerSlot } from '@daoyuan/effect-kit/react';

/** Tiles play out for this long before a folding group drops them. */
const FOLD_OUT_MS = 170;
/** The staggered play-in of an unfolding group's tiles. */
const FOLD_IN_MS = 520;

type Motion = Readonly<{ keys: readonly string[]; kind: 'in' | 'out' }>;

function reducedMotion(): boolean {
  return typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

export interface FolderFoldState {
  collapsed: boolean;
  /** `v2-group` state classes: folded, and playing in or out. */
  className: string;
  onKeyDown: (event: KeyboardEvent<HTMLButtonElement>) => void;
  onToggle: (event: MouseEvent<HTMLButtonElement>) => void;
}

/**
 * Folder groups fold in place. Folding plays the tiles out and then removes them; unfolding inserts
 * them and plays them in, staggered. Alt-click (or Alt+Enter) sets every group to the clicked group's
 * new state; ArrowLeft folds and ArrowRight unfolds.
 */
export function useFolderFold(keys: readonly string[]) {
  const [folded, setFolded] = useState<ReadonlySet<string>>(() => new Set());
  const [motion, setMotion] = useState<Motion | null>(null);
  const timer = useTimerSlot();

  const setFold = useCallback((targets: readonly string[], close: boolean) => {
    timer.clear();
    const apply = () => setFolded((current) => {
      const next = new Set(current);
      for (const key of targets) {
        if (close) next.add(key);
        else next.delete(key);
      }
      return next;
    });
    if (reducedMotion()) {
      apply();
      setMotion(null);
      return;
    }
    if (close) {
      setMotion({ keys: targets, kind: 'out' });
      timer.arm(FOLD_OUT_MS, () => {
        apply();
        setMotion(null);
      });
    } else {
      apply();
      setMotion({ keys: targets, kind: 'in' });
      timer.arm(FOLD_IN_MS, () => setMotion(null));
    }
  }, [timer]);

  const group = (key: string): FolderFoldState => {
    const collapsed = folded.has(key);
    const moving = motion?.keys.includes(key) ? motion.kind : null;
    return {
      collapsed,
      className: `v2-group${collapsed ? ' is-collapsed' : ''}${moving === 'in' ? ' is-entering' : moving === 'out' ? ' is-leaving' : ''}`,
      onToggle: (event) => setFold(event.altKey ? keys : [key], !collapsed),
      onKeyDown: (event) => {
        if (event.key === 'ArrowLeft' && !collapsed) {
          event.preventDefault();
          setFold([key], true);
        } else if (event.key === 'ArrowRight' && collapsed) {
          event.preventDefault();
          setFold([key], false);
        }
      },
    };
  };

  const anyOpen = keys.some((key) => !folded.has(key));
  return {
    anyOpen,
    group,
    toggleAll: () => setFold(keys, anyOpen),
  };
}
