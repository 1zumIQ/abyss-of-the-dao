'use client';

import { useState } from 'react';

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

/**
 * 关键词 chip 编辑器:Enter 或逗号(半角/全角)确认一条,每条一个 chip 带删除;
 * 自动 trim 与去重。数据仍是 string[],对 adapter 透明。
 */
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
                aria-label={`删除${itemLabel} ${value}`}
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
          placeholder={values.length === 0 ? placeholder : `继续添加${itemLabel}`}
          autoComplete="off"
          maxLength={maxLength}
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
  return (
    <StringChips
      {...props}
      countLabel="个关键词"
      itemLabel="关键词"
      placeholder="回车添加关键词"
    />
  );
}
