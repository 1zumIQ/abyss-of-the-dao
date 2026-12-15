'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import type { MobileShellSearchRegistration } from '@daoyuan/ui/mobile-shell';
import * as Effect from 'effect/Effect';
import { ChevronRight, Copy, Ellipsis, Search } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import {
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';

import { awaitPort } from '@daoyuan/effect-kit/ports';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import {
  WORKSHOP_ADMIN_SEARCH_MAX_CHARS,
  workshopAdminSearchSchemaV1,
} from '@daoyuan/workshop-governance/identity/domain';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';

import { messages } from './shared-messages';
import './administration-list.css';

/** List toolbar: search first, filters that apply as soon as one is picked, the result count last; the URL holds the state. */
export function AdministrationToolbar({ children }: Readonly<{ children: ReactNode }>) {
  return <div className="c-admin-toolbar">{children}</div>;
}

/** One filter as a segmented row of links; picking an option replaces the URL and keeps the scroll position. */
export function AdministrationFilter<Value extends string>({
  label,
  value,
  options,
}: Readonly<{
  label: string;
  value: Value;
  /** `phoneLabel` names an option on phones, where the filter's label is hidden ("Any status"). */
  options: readonly Readonly<{ value: Value; label: string; phoneLabel?: string; href: Route }>[];
}>) {
  const labelId = useId();
  return (
    <div className="c-admin-filter">
      <span className="c-admin-filter__label" id={labelId}>{label}</span>
      <div aria-labelledby={labelId} className="c-segmented" role="group">
        {options.map((option) => (
          <NavigationLink
            key={option.value}
            aria-current={option.value === value ? 'page' : undefined}
            className="c-segmented__item"
            href={option.href}
            replace
            scroll={false}
          >
            {option.phoneLabel === undefined ? option.label : <>
              <span className="c-admin-filter__option-wide">{option.label}</span>
              <span className="c-admin-filter__option-phone">{option.phoneLabel}</span>
            </>}
          </NavigationLink>
        ))}
      </div>
    </div>
  );
}

/** How long typing pauses before the search reaches the URL. */
const SEARCH_COMMIT_DELAY_MILLISECONDS = 300;

/**
 * A list's search. The draft reaches the URL once typing pauses, replacing the history entry and
 * returning to the first page; a search the URL gains elsewhere (the rail, a filter link) replaces
 * the draft. Pass the result to the page, whose phone top bar carries it, and to
 * AdministrationSearchField in the toolbar.
 */
export function useAdministrationSearch({
  hrefFor,
  label,
  placeholder,
  value,
}: Readonly<{
  /** The list's URL for a search with the current filters, on its first page. */
  hrefFor: (search: string) => Route;
  label: string;
  placeholder: string;
  /** The search the URL holds. */
  value: string;
}>): MobileShellSearchRegistration {
  const router = useRouter();
  const [draft, setDraft] = useState(value);
  const [shown, setShown] = useState(value);
  const [sent, setSent] = useState<string | null>(null);
  if (value !== shown) {
    setShown(value);
    // The URL catching up with this field's own commit keeps what was typed since.
    if (value !== sent) setDraft(value);
  }

  const parsed = workshopAdminSearchSchemaV1.safeParse(draft);
  const next = parsed.success && parsed.data !== value ? parsed.data : null;
  const href = next === null ? null : hrefFor(next);
  useScopedEffect(() => {
    if (next === null || href === null) return Effect.void;
    return Effect.sleep(SEARCH_COMMIT_DELAY_MILLISECONDS).pipe(Effect.andThen(Effect.sync(() => {
      setSent(next);
      router.replace(href, { scroll: false });
    })));
  }, [href, next, router]);

  return useMemo(() => ({
    label,
    placeholder,
    value: draft,
    onValueChange: setDraft,
  }), [draft, label, placeholder]);
}

function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof HTMLElement
    && (target.isContentEditable || target.closest('input, textarea, select') !== null);
}

/**
 * The toolbar's search field. Text being composed with an input method stays local until it is
 * committed, and `/` focuses the field from anywhere on the page. Phones hide it; the top bar
 * carries the same search.
 */
export function AdministrationSearchField({
  search,
}: Readonly<{ search: MobileShellSearchRegistration }>) {
  const inputRef = useRef<HTMLInputElement>(null);
  const composingRef = useRef(false);
  const [text, setText] = useState(search.value);
  const [shown, setShown] = useState(search.value);
  if (search.value !== shown) {
    setShown(search.value);
    setText(search.value);
  }

  useEffect(() => {
    function focusOnSlash(event: KeyboardEvent) {
      if (
        event.key !== '/'
        || event.defaultPrevented
        || event.altKey
        || event.ctrlKey
        || event.metaKey
        || isTypingTarget(event.target)
      ) return;
      event.preventDefault();
      inputRef.current?.focus();
    }
    document.addEventListener('keydown', focusOnSlash);
    return () => document.removeEventListener('keydown', focusOnSlash);
  }, []);

  return (
    <label className="c-admin-search">
      <Search aria-hidden="true" />
      <span className="sr-only">{search.label}</span>
      <input
        ref={inputRef}
        aria-keyshortcuts="/"
        {...codePointLimit(WORKSHOP_ADMIN_SEARCH_MAX_CHARS)}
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
      <kbd aria-hidden="true">/</kbd>
    </label>
  );
}

/**
 * A list with no rows. When a search or filter narrowed it, one action returns to the whole list;
 * an unfiltered empty list has nothing to clear.
 */
export function AdministrationEmptyResults({
  clearHref,
  description,
  title,
}: Readonly<{
  /** The list without its search and filters, or null when none is applied. */
  clearHref: Route | null;
  description: string;
  title: string;
}>) {
  const translateCopy = useTranslations(messages);
  return (
    <div className="c-empty c-admin-empty">
      <span aria-hidden="true" className="c-admin-empty__icon"><Search /></span>
      <p className="c-empty__title">{title}</p>
      <p className="c-empty__description">{description}</p>
      {clearHref ? (
        <div className="c-empty__action">
          <Button asChild variant="outline">
            <NavigationLink href={clearHref} replace scroll={false}>
              {translateCopy('administrationlist.clearFilters')}
            </NavigationLink>
          </Button>
        </div>
      ) : null}
    </div>
  );
}

/** The number of rows the list shows, announced when a search or filter changes it. */
export function AdministrationResultCount({ count }: Readonly<{ count: number }>) {
  const translateCopy = useTranslations(messages);
  return (
    <span className="c-admin-toolbar__count" role="status">
      {translateCopy('administrationlist.shown', { count })}
    </span>
  );
}

const identityTones = ['gold', 'jade', 'ink'] as const;

type IdentityTone = (typeof identityTones)[number];

/** A stable avatar tone per key, so one account keeps its colour on every list. */
function identityTone(key: string): IdentityTone {
  let hash = 0;
  for (const character of key) hash = (hash * 31 + character.charCodeAt(0)) >>> 0;
  return identityTones[hash % identityTones.length]!;
}

/**
 * The cover of a row's identity: a work's or item's square, or an account's round avatar. It shows
 * the title's first character, or an icon for a thing without a name of its own.
 */
export type AdministrationCover = Readonly<
  { shape?: 'round' } & ({ toneKey: string } | { icon: ReactNode; tone: IdentityTone })
>;

export function AdministrationCoverMark({
  title,
  cover,
}: Readonly<{ title: string; cover: AdministrationCover }>) {
  return (
    <span
      aria-hidden="true"
      className="c-admin-ident__cover"
      data-shape={cover.shape}
      data-tone={'icon' in cover ? cover.tone : identityTone(cover.toneKey)}
    >
      {'icon' in cover ? cover.icon : Array.from(title)[0]}
    </span>
  );
}

/**
 * Identity cell: a cover, a title that names the account or work, one line of context. The title
 * links when the thing has a page.
 */
export function AdministrationIdentity({
  title,
  href,
  context,
  ...cover
}: Readonly<{
  title: string;
  href?: Route;
  context: ReactNode;
}> & AdministrationCover) {
  return (
    <div className="c-admin-ident">
      <AdministrationCoverMark cover={cover} title={title} />
      <div className="c-admin-ident__text">
        {href
          ? <NavigationLink className="c-admin-ident__title" href={href}>{title}</NavigationLink>
          : <span className="c-admin-ident__title">{title}</span>}
        <span className="c-admin-ident__sub">{context}</span>
      </div>
    </div>
  );
}

/**
 * A list shown as a table on wider screens and as stacked rows on phones. Both forms render and CSS
 * shows one, so each keeps its own semantics. A stacked row opens the row's page, which carries the
 * actions the table keeps in its row menu.
 */
export function AdministrationList({
  label,
  table,
  rows,
}: Readonly<{
  label: string;
  /** The table, without its frame. */
  table: ReactNode;
  /** One AdministrationStackRow per table row. */
  rows: ReactNode;
}>) {
  return (
    <div className="c-admin-list">
      <div className="c-admin-table">{table}</div>
      <ul aria-label={label} className="c-admin-stack">{rows}</ul>
    </div>
  );
}

/** A row on phones: the identity, one line of context and the row's state; the whole row opens its page. */
export function AdministrationStackRow({
  title,
  href,
  context,
  end,
  ...cover
}: Readonly<{
  title: string;
  href: Route;
  context: ReactNode;
  end: ReactNode;
}> & AdministrationCover) {
  return (
    <li>
      <NavigationLink className="c-admin-stack__row" href={href}>
        <AdministrationCoverMark cover={cover} title={title} />
        <span className="c-admin-stack__main">
          <span className="c-admin-ident__title">{title}</span>
          <span className="c-admin-ident__sub">{context}</span>
        </span>
        <span className="c-admin-stack__end">
          {end}
          <ChevronRight aria-hidden="true" className="c-admin-stack__chevron" />
        </span>
      </NavigationLink>
    </li>
  );
}

/**
 * A row's ⋯ menu, which holds everything but the row's one inline action, copying its ID included.
 * Pausing the page closes it.
 */
export function AdministrationRowMenu({
  children,
  disabled = false,
  label,
}: Readonly<{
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

export function AdministrationRowMenuLink({
  children,
  href,
  icon,
}: Readonly<{ children: ReactNode; href: Route; icon: ReactNode }>) {
  return (
    <DropdownMenuItem asChild>
      <NavigationLink href={href}>{icon}{children}</NavigationLink>
    </DropdownMenuItem>
  );
}

/** A menu item that acts on the row; a danger item takes the error tone in text, not colour alone. */
export function AdministrationRowMenuAction({
  children,
  disabled,
  icon,
  onSelect,
  tone,
}: Readonly<{
  children: ReactNode;
  disabled?: boolean;
  icon: ReactNode;
  onSelect: () => void;
  tone?: 'danger';
}>) {
  return (
    <DropdownMenuItem data-tone={tone} disabled={disabled} onSelect={onSelect}>
      {icon}{children}
    </DropdownMenuItem>
  );
}

/**
 * Copies the row's ID and keeps the menu open to confirm it. When every copy method fails, the ID
 * is shown for manual copying instead.
 */
export function AdministrationRowMenuCopy({
  label,
  operation,
  value,
}: Readonly<{ label: string; operation: string; value: string }>) {
  const translateCopy = useTranslations(messages);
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
          {copied ? translateCopy('administrationlist.copied') : value}
        </p>
      )}
    </>
  );
}

export function AdministrationRowMenuSeparator() {
  return <DropdownMenuSeparator />;
}
