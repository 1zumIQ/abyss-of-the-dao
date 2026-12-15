'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@daoyuan/editor/ui/messages';


import { useState } from 'react';

import { WORKSHOP_CONTENT_LIMITS } from '@daoyuan/domain/dymod/content-text';

export interface KeywordChipsProps {
  disabled: boolean;
  id: string;
  onChange: (values: readonly string[]) => void;
  values: readonly string[];
}

export interface StringChipsProps extends KeywordChipsProps {
  countLabel: string;
  itemLabel: string;
  maxLength?: number;
  placeholder: string;
}

function splitTokens(raw: string): readonly string[] {
  return raw
    .split(/[,，]/u)
    .map((token) => token.trim())
    .filter((token) => token.length > 0);
}

/** Keyword chip editor: Enter or either comma form confirms a trimmed, deduplicated keyword. Each chip supports deletion. The adapter still receives string[]. */
export function StringChips({
  countLabel,
  disabled,
  id,
  itemLabel,
  maxLength,
  onChange,
  placeholder,
  values,
}: StringChipsProps) {
  const translateCopy = useTranslations(messages);
  const [text, setText] = useState('');

  const addTokens = (tokens: readonly string[]) => {
    const next = [...values];
    for (const token of tokens) {
      if (!next.includes(token)) next.push(token);
    }
    if (next.length !== values.length) onChange(next);
  };

  const commitText = () => {
    addTokens(splitTokens(text));
    setText('');
  };

  const removeValue = (value: string) => {
    onChange(values.filter((candidate) => candidate !== value));
  };

  return (
    <div className="c-entries-chips">
      {values.length > 0 ? (
        <ul className="c-entries-chips__list">
          {values.map((value) => (
            <li key={value} className="c-entries-chips__chip">
              <span className="c-entries-chips__text">{value}</span>
              <button
                type="button"
                className="c-entries-chips__remove"
                aria-label={translateCopy("stringchips.delete", { value1: String(itemLabel), value2: String(value) })}
                disabled={disabled}
                onClick={() => removeValue(value)}
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                  <path
                    d="M4 4l8 8M12 4l-8 8"
                    stroke="currentColor"
                    strokeWidth="1.5"
                    strokeLinecap="round"
                  />
                </svg>
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="c-entries-chips__entry">
        <input
          id={id}
          className="c-entries-chips__input"
          type="text"
          value={text}
          disabled={disabled}
          placeholder={values.length === 0 ? placeholder : translateCopy("stringchips.addAnother", { value1: String(itemLabel) })}
          autoComplete="off"
          {...codePointLimit(maxLength)}
          onChange={(event) => {
            const raw = event.currentTarget.value;
            if (!/[,，]/u.test(raw)) {
              setText(raw);
              return;
            }
            const segments = raw.split(/[,，]/u);
            addTokens(splitTokens(segments.slice(0, -1).join(',')));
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
        <span className="c-entries-chips__count">{values.length} {countLabel}</span>
      </div>
    </div>
  );
}

export function KeywordChips(props: KeywordChipsProps) {
  const translateCopy = useTranslations(messages);
  return (
    <StringChips
      {...props}
      maxLength={WORKSHOP_CONTENT_LIMITS.keyword}
      countLabel={translateCopy("keywordchips.keywords")}
      itemLabel={translateCopy("keywordchips.keyword")}
      placeholder={translateCopy("keywordchips.pressEnterToAddAKeyword")}
    />
  );
}
