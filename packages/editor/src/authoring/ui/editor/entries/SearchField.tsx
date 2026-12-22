'use client';
import { Button } from '@daoyuan/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { ListFilter, Search } from 'lucide-react';
import type { ReactNode, Ref } from 'react';

/** Whether a search for entry names and IDs matches one of an entry's `values`. */
export function matchesEntrySearch(query: string, ...values: readonly string[]): boolean {
  const needle = query.trim().toLowerCase();
  return needle === '' || values.some((value) => value.toLowerCase().includes(needle));
}

/**
 * A search field with its filter inside, at its end (styled in entries.css):
 * the toolbar around it keeps one row at every width.
 */
export function SearchField({
  inputRef,
  id,
  value,
  placeholder,
  label,
  disabled,
  shortcut,
  end,
  onChange,
}: Readonly<{
  inputRef?: Ref<HTMLInputElement>;
  id?: string;
  value: string;
  placeholder: string;
  /** The accessible name of the input. */
  label: string;
  disabled?: boolean;
  /** Shows the "/" key that focuses this field. */
  shortcut?: boolean;
  /** The controls at the field's end, such as a {@link FilterMenu}. */
  end?: ReactNode;
  onChange: (value: string) => void;
}>) {
  return (
    <div className="c-search">
      <Search aria-hidden="true" />
      <input
        ref={inputRef}
        id={id}
        type="search"
        value={value}
        placeholder={placeholder}
        aria-label={label}
        autoCapitalize="none"
        spellCheck={false}
        disabled={disabled}
        onChange={(event) => onChange(event.currentTarget.value)}
      />
      {shortcut ? <kbd className="c-kbd">/</kbd> : null}
      {end ? <span className="c-search__end">{end}</span> : null}
    </div>
  );
}

/**
 * The filter at a search field's end: a round ghost button that opens one
 * radio group. A badge shows while the filter is on.
 */
export function FilterMenu<Value extends string>({
  label,
  heading,
  value,
  active,
  options,
  disabled,
  onChange,
}: Readonly<{
  /** The trigger's accessible name and title: what the filter is set to. */
  label: string;
  /** The group heading inside the menu. */
  heading: string;
  value: Value;
  active: boolean;
  options: readonly Readonly<{ value: Value; label: string }>[];
  disabled?: boolean;
  onChange: (value: Value) => void;
}>) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          type="button"
          size="icon-sm"
          variant="ghost"
          className="c-filter-btn c-search__filter"
          aria-label={label}
          title={label}
          disabled={disabled}
        >
          <ListFilter aria-hidden="true" />
          {active ? <span className="c-icon-btn__badge">1</span> : null}
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="c-ed-menu">
        <p className="c-ed-menu__label">{heading}</p>
        <DropdownMenuRadioGroup value={value} onValueChange={(next) => onChange(next as Value)}>
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>{option.label}</DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
