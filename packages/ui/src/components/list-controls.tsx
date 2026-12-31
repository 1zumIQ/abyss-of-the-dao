'use client';

import * as Effect from 'effect/Effect';
import { Copy, Ellipsis, Search } from 'lucide-react';
import { useEffectEvent, useRef, useState, type ReactNode } from 'react';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import { useTranslations } from '@daoyuan/i18n/react';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { uiMessages } from '@daoyuan/ui/messages';
import type { MobileShellSearchRegistration } from '@daoyuan/ui/mobile-shell';
import { useSearchShortcut } from '@daoyuan/ui/search-shortcut';

/*
 * The search and row menu of the management lists, whichever package owns the list. They draw the
 * administration frame's c-admin-* classes, whose styles the host's frame supplies.
 */

/** How long typing pauses before a search applies. */
const SEARCH_COMMIT_DELAY_MILLISECONDS = 300;

/**
 * A list search's draft, which applies once typing pauses. A search the list gains elsewhere
 * replaces the draft; the list catching up with this draft's own commit keeps what was typed since.
 */
export function useSearchDraft({ normalize, onCommit, scope, value }: Readonly<{
  /** The search a draft asks for, or null when it asks for none. */
  normalize(draft: string): string | null;
  onCommit(search: string): void;
  /** The filters the search applies with, when the commit carries them; a change commits again with the new ones. */
  scope?: string;
  /** The search the list shows. */
  value: string;
}>): readonly [draft: string, setDraft: (draft: string) => void] {
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  const [sent, setSent] = useState<string | null>(null);
  if (value !== shown) {
    setShown(value);
    if (value !== sent) setDraft(value);
  }

  const normalized = normalize(draft);
  const next = normalized === value ? null : normalized;
  const commit = useEffectEvent((search: string) => {
    setSent(search);
    onCommit(search);
  });
  useScopedEffect(() => (next === null
    ? undefined
    : Effect.andThen(Effect.sleep(SEARCH_COMMIT_DELAY_MILLISECONDS), Effect.sync(() => commit(next)))
  ), [next, scope]);
  return [draft, setDraft];
}

/**
 * A list toolbar's search field. Text being composed with an input method stays local until it is
 * committed, and `/` focuses the field from anywhere on the page.
 */
export function ListSearchField({ maxCodePoints, search, shortcutHint = true }: Readonly<{
  maxCodePoints: number;
  search: Pick<MobileShellSearchRegistration, 'label' | 'onValueChange' | 'placeholder' | 'value'>;
  /** Shows the `/` key in the field. */
  shortcutHint?: boolean;
}>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const composingRef = useRef(false);
  const [text, setText] = useState(search.value);
  const [shown, setShown] = useState(search.value);
  if (search.value !== shown) {
    setShown(search.value);
    setText(search.value);
  }
  useSearchShortcut(inputRef);

  return (
    <label className="c-admin-search">
      <Search aria-hidden="true" />
      <span className="sr-only">{search.label}</span>
      <input
        ref={inputRef}
        aria-keyshortcuts="/"
        {...codePointLimit(maxCodePoints)}
        onChange={(event) => {
          setText(event.currentTarget.value);
          if (!composingRef.current) search.onValueChange(event.currentTarget.value);
        }}
        onCompositionEnd={(event) => {
          composingRef.current = false;
          search.onValueChange(event.currentTarget.value);
        }}
        onCompositionStart={() => { composingRef.current = true; }}
        placeholder={search.placeholder}
        type="search"
        value={text}
      />
      {shortcutHint ? <kbd aria-hidden="true">/</kbd> : null}
    </label>
  );
}

/**
 * A row's ⋯ menu, which holds everything but the row's one inline action, copying its ID included.
 * Pausing the page closes it.
 */
export function ListRowMenu({ children, disabled = false, label }: Readonly<{
  children: ReactNode;
  disabled?: boolean;
  /** Names the row, e.g. "More for 青云宗扩展". */
  label: string;
}>) {
  return (
    <DropdownMenu key={disabled ? 'paused' : 'active'}>
      <DropdownMenuTrigger asChild>
        <button aria-label={label} className="c-admin-icon-button" disabled={disabled} type="button">
          <Ellipsis aria-hidden="true" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="c-admin-menu" collisionPadding={12}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/**
 * Copies the row's ID and keeps the menu open to confirm it. When every copy method fails, the ID
 * is shown for manual copying instead.
 */
export function ListRowMenuCopy({ label, operation, value }: Readonly<{ label: string; operation: string; value: string }>) {
  const t = useTranslations(uiMessages);
  const [copied, setCopied] = useState<boolean | null>(null);
  return (
    <>
      <DropdownMenuItem
        onSelect={(event) => {
          event.preventDefault();
          void runPromise(Effect.map(
            awaitPort(writeClipboardText(value, { operation })),
            (result) => setCopied(result.ok),
          ));
        }}
      >
        <Copy aria-hidden="true" />{label}
      </DropdownMenuItem>
      {copied === null ? null : (
        <p className={copied ? 'c-menu__note' : 'c-menu__note c-mono'} role="status">
          {copied ? t('copied') : value}
        </p>
      )}
    </>
  );
}
