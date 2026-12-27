'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { Checkbox } from '@daoyuan/ui/checkbox';
import { HelpHint } from '@daoyuan/ui/help-hint';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@daoyuan/ui/tooltip';
import { Button } from '@daoyuan/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { ChevronDown, Undo2, X } from 'lucide-react';
import { useRef, useState, type ComponentProps, type ReactElement, type ReactNode } from 'react';

// Form controls of the entry editor sections (styled in entries.css), shared by the entry forms.

/** The mark after a field's label when a replacement changed it; its tip names the original value. */
export function ChangedMark({ label, tip }: Readonly<{ label: string; tip: string }>) {
  return (
    <Tip content={<span className="c-tip-text">{tip}</span>}>
      <span className="c-mark" tabIndex={0}>{label}</span>
    </Tip>
  );
}

/** Revert on a line diff block's first row: puts that block back as the original has it. */
export function LineBlockRevert({
  disabled,
  label,
  onRevert,
  tip,
}: Readonly<{ disabled: boolean; label: string; onRevert: () => void; tip: string }>) {
  return (
    <Tip content={tip}>
      <Button type="button" variant="ghost" size="xs" disabled={disabled} onClick={onRevert}>
        <Undo2 aria-hidden="true" />
        {label}
      </Button>
    </Tip>
  );
}

function focusVisible(element: HTMLElement | null): boolean {
  try {
    return element?.matches(':focus-visible') ?? false;
  } catch {
    // Engines without :focus-visible count every focus as keyboard focus.
    return true;
  }
}

/**
 * A tooltip on one trigger element; explanatory text and truncated values show here.
 * With `pointerOrKeyboard`, focus the page moves there itself (such as an entry
 * title focused on open) does not open it: only hover and keyboard focus do.
 */
export function Tip({
  align,
  children,
  className,
  content,
  pointerOrKeyboard = false,
  side = 'top',
}: Readonly<{
  align?: ComponentProps<typeof TooltipContent>['align'];
  children: ReactElement;
  className?: string;
  content: ReactNode;
  pointerOrKeyboard?: boolean;
  side?: ComponentProps<typeof TooltipContent>['side'];
}>) {
  const [open, setOpen] = useState(false);
  const hoveringRef = useRef(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const controlled = pointerOrKeyboard ? {
    open,
    onOpenChange: (next: boolean) => {
      if (next && !hoveringRef.current && !focusVisible(triggerRef.current)) return;
      setOpen(next);
    },
  } : {};
  return (
    <TooltipProvider delayDuration={300}>
      <Tooltip {...controlled}>
        <TooltipTrigger
          asChild
          ref={pointerOrKeyboard ? (node) => { triggerRef.current = node; } : undefined}
          onPointerEnter={pointerOrKeyboard ? () => { hoveringRef.current = true; } : undefined}
          onPointerLeave={pointerOrKeyboard ? () => { hoveringRef.current = false; } : undefined}
        >
          {children}
        </TooltipTrigger>
        <TooltipContent side={side} align={align} className={className}>{content}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/** A bold tooltip title over a short explanation. */
export function TipText({ title, children }: Readonly<{ title: ReactNode; children?: ReactNode }>) {
  return (
    <span className="c-picker__tip">
      <b>{title}</b>
      {children}
    </span>
  );
}

/**
 * A field label row: the label text, an optional help hint, then an aside at
 * the end of the row. Only the text labels the control, so the hint and the
 * aside stay out of its accessible name.
 */
export function FieldLabel({
  aside,
  as = 'label',
  children,
  help,
  htmlFor,
  id,
  label,
}: Readonly<{
  aside?: ReactNode;
  as?: 'label' | 'div';
  children?: ReactNode;
  help?: ReactNode;
  htmlFor?: string;
  id?: string;
  label: string;
}>) {
  return (
    <div className="c-label">
      {as === 'label'
        ? <label htmlFor={htmlFor} id={id}>{label}</label>
        : <span id={id}>{label}</span>}
      {help ? <HelpHint label={label} size="compact">{help}</HelpHint> : null}
      {children}
      {aside !== undefined && aside !== null && aside !== false
        ? <span className="c-label__aside">{aside}</span>
        : null}
    </div>
  );
}

/** A section with its heading row. */
export function Section({
  children,
  className,
  help,
  title,
  titleId,
}: Readonly<{
  children: ReactNode;
  className?: string;
  help?: ReactNode;
  title: string;
  titleId?: string;
}>) {
  return (
    <section className={className ? `c-sec ${className}` : 'c-sec'} aria-labelledby={titleId}>
      <div className="c-sec__head">
        <h4 id={titleId}>{title}</h4>
        {help ? <HelpHint label={title} size="compact">{help}</HelpHint> : null}
      </div>
      {children}
    </section>
  );
}

/** A checkbox with its label text and an optional help hint. */
export function CheckField({
  checked,
  disabled,
  help,
  id,
  label,
  onChange,
}: Readonly<{
  checked: boolean;
  disabled: boolean;
  help?: ReactNode;
  id: string;
  label: string;
  onChange: (checked: boolean) => void;
}>) {
  return (
    <div className="c-check">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        onCheckedChange={(value) => onChange(value === true)}
      />
      <label htmlFor={id}>{label}</label>
      {help ? <HelpHint label={label} size="compact">{help}</HelpHint> : null}
    </div>
  );
}

/** A group of settings in the Advanced panel: a small heading over rows split by hairlines. */
export function SettingsGroup({
  children,
  help,
  title,
}: Readonly<{ children: ReactNode; help?: ReactNode; title: string }>) {
  return (
    <section className="c-adv-group" aria-label={title}>
      <h5 className="c-adv-group__head">
        {title}
        {help ? <HelpHint label={title} size="compact">{help}</HelpHint> : null}
      </h5>
      <div className="c-adv-group__rows">{children}</div>
    </section>
  );
}

/**
 * One setting row: its label, with a description line where given, beside a
 * control of fixed width. With `stack`, the control takes the row's width under
 * its label.
 */
export function SettingRow({
  children,
  description,
  invalid = false,
  label,
  stack = false,
}: Readonly<{
  children: ReactNode;
  description?: ReactNode;
  invalid?: boolean;
  label: ReactNode;
  stack?: boolean;
}>) {
  return (
    <div className={stack ? 'c-set c-set--stack' : 'c-set'} data-invalid={invalid ? true : undefined}>
      <div className="c-set__label">
        {label}
        {description ? <p className="c-set__desc">{description}</p> : null}
      </div>
      <div className="c-set__control">{children}</div>
    </div>
  );
}

/** One of a few exclusive options, as the shipped segmented control. */
export function Segmented<Value extends string>({
  disabled = false,
  fill = false,
  label,
  onChange,
  options,
  pressedId,
  value,
}: Readonly<{
  disabled?: boolean;
  fill?: boolean;
  label: string;
  onChange: (value: Value) => void;
  options: readonly (readonly [Value, string])[];
  /** Element ID of the pressed option, which issue navigation focuses. */
  pressedId?: string;
  value: Value;
}>) {
  return (
    <div className={fill ? 'c-segmented c-segmented--fill' : 'c-segmented'} role="group" aria-label={label}>
      {options.map(([option, text]) => (
        <button
          key={option}
          id={option === value ? pressedId : undefined}
          type="button"
          className="c-segmented__item"
          aria-pressed={option === value}
          disabled={disabled}
          onClick={() => onChange(option)}
        >
          {text}
        </button>
      ))}
    </div>
  );
}

const TOKEN_SEPARATOR = /[,，]/u;

/** The trimmed, non-empty tokens of separated text segments. */
function tokensOf(segments: readonly string[]): readonly string[] {
  return segments.map((token) => token.trim()).filter((token) => token.length > 0);
}

/**
 * Tags in one input row: Enter, a comma or leaving the field adds the trimmed
 * text, without duplicates; Backspace in the empty input removes the last tag.
 */
export function TagsInput({
  disabled,
  id,
  inputLabel,
  maxLength,
  onChange,
  placeholder,
  removeLabel,
  values,
}: Readonly<{
  disabled: boolean;
  id: string;
  inputLabel: string;
  maxLength?: number;
  onChange: (values: readonly string[]) => void;
  placeholder: string;
  removeLabel: (value: string) => string;
  values: readonly string[];
}>) {
  const [text, setText] = useState('');

  const addTokens = (tokens: readonly string[]) => {
    const next = [...values];
    for (const token of tokens) {
      if (!next.includes(token)) next.push(token);
    }
    if (next.length !== values.length) onChange(next);
  };
  const commitText = () => {
    addTokens(tokensOf(text.split(TOKEN_SEPARATOR)));
    setText('');
  };
  const removeValue = (value: string) => {
    onChange(values.filter((candidate) => candidate !== value));
  };

  return (
    <div className="c-tags">
      {values.map((value) => (
        <Tip key={value} content={value}>
          <span className="c-tag" tabIndex={0}>
            <span>{value}</span>
            <button
              type="button"
              aria-label={removeLabel(value)}
              disabled={disabled}
              onClick={() => removeValue(value)}
            >
              <X aria-hidden="true" />
            </button>
          </span>
        </Tip>
      ))}
      <input
        id={id}
        className="c-tags__input"
        type="text"
        value={text}
        disabled={disabled}
        placeholder={placeholder}
        aria-label={inputLabel}
        autoComplete="off"
        {...codePointLimit(maxLength)}
        onChange={(event) => {
          const raw = event.currentTarget.value;
          const segments = raw.split(TOKEN_SEPARATOR);
          if (segments.length === 1) {
            setText(raw);
            return;
          }
          addTokens(tokensOf(segments.slice(0, -1)));
          setText(segments.at(-1) ?? '');
        }}
        onKeyDown={(event) => {
          // An IME uses Enter to accept its candidate; keyCode 229 covers browsers that report composition only there.
          if (event.nativeEvent.isComposing || event.keyCode === 229) return;
          if (event.key === 'Enter') {
            event.preventDefault();
            commitText();
            return;
          }
          if (event.key === 'Backspace' && text === '' && values.length > 0 && !disabled) {
            event.preventDefault();
            removeValue(values[values.length - 1]!);
          }
        }}
        onBlur={commitText}
      />
    </div>
  );
}

/** The menu beside a text field that picks one of the given values. */
export function ValueMenu({
  disabled,
  label,
  onChange,
  options,
  title,
  value,
}: Readonly<{
  disabled: boolean;
  /** Accessible name of the menu button. */
  label: string;
  onChange: (value: string) => void;
  options: readonly Readonly<{ value: string; label: string }>[];
  /** Heading of the menu. */
  title: string;
  value: string;
}>) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button type="button" variant="outline" size="icon" disabled={disabled} aria-label={label}>
          <ChevronDown aria-hidden="true" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="c-ed-menu">
        <p className="c-ed-menu__label">{title}</p>
        <DropdownMenuRadioGroup value={value} onValueChange={onChange}>
          {options.map((option) => (
            <DropdownMenuRadioItem key={option.value} value={option.value}>
              <span className="c-ed-menu__grow">{option.label}</span>
            </DropdownMenuRadioItem>
          ))}
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
