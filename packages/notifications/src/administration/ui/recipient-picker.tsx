'use client';

import { useEffect, useId, useState } from 'react';
import useSWR from 'swr';
import { X } from 'lucide-react';
import { useTranslations } from '@daoyuan/i18n/react';
import { NOTIFICATION_ADMIN_SEARCH_MAX_CHARS, NOTIFICATION_SEND_RECIPIENT_LIMIT } from '@daoyuan/notifications/contracts';

import { useNotificationAdministration } from './host';
import { messages } from './messages';

/** A picked recipient: a profile found by name, or a Discord ID pasted as is. */
export type PickedRecipient = Readonly<{ discordId: string; displayName: string | null; username: string | null }>;

const DISCORD_ID_LIST = /^\s*\d{17,20}(?:[\s,]+\d{17,20})*\s*$/u;
/** How long typing pauses before the picker searches. */
const SEARCH_DELAY_MILLISECONDS = 250;

/**
 * Recipients by name or @username, or Discord IDs pasted one per line. Suggestions form a
 * listbox under the field; Enter or a click adds the highlighted person.
 */
export function RecipientPicker({ value, disabled, onChange }: Readonly<{
  value: readonly PickedRecipient[];
  disabled: boolean;
  onChange(value: readonly PickedRecipient[]): void;
}>) {
  const copy = useTranslations(messages);
  const { client } = useNotificationAdministration();
  const listId = useId();
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  useEffect(() => {
    const timer = window.setTimeout(() => setSearch(text.trim()), SEARCH_DELAY_MILLISECONDS);
    return () => window.clearTimeout(timer);
  }, [text]);
  const directory = useSWR(
    search === '' || DISCORD_ID_LIST.test(search) ? null : ['notification-administration', 'recipients', search],
    () => client.loadRecipients(search),
    { refreshInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false, keepPreviousData: true },
  );
  const picked = new Set(value.map((recipient) => recipient.discordId));
  const suggestions = text.trim() === '' ? [] : (directory.data?.people ?? []).filter((person) => !picked.has(person.discordId));
  const full = value.length >= NOTIFICATION_SEND_RECIPIENT_LIMIT;

  function add(recipients: readonly PickedRecipient[]) {
    const next = [...value];
    for (const recipient of recipients) {
      if (next.length >= NOTIFICATION_SEND_RECIPIENT_LIMIT) break;
      if (!next.some((item) => item.discordId === recipient.discordId)) next.push(recipient);
    }
    onChange(next);
    setText('');
    setActive(0);
  }

  function addPasted(raw: string): boolean {
    if (!DISCORD_ID_LIST.test(raw)) return false;
    add(raw.trim().split(/[\s,]+/u).map((discordId) => ({ discordId, displayName: null, username: null })));
    return true;
  }

  const option = suggestions[Math.min(active, suggestions.length - 1)];
  return <div className="c-notification-form__field">
    <span className="c-notification-form__label" id={`${listId}-label`}>{copy('recipients')}</span>
    <div className="c-notification-recipients" aria-disabled={disabled}>
      {value.map((recipient) => {
        const name = recipient.displayName ?? recipient.discordId;
        return <span key={recipient.discordId} className="c-notification-recipients__person">
          {name}
          {recipient.username ? <span className="c-notification-recipients__username">@{recipient.username}</span> : null}
          <button aria-label={copy('removeRecipient', { name })} disabled={disabled} type="button" onClick={() => onChange(value.filter((item) => item.discordId !== recipient.discordId))}>
            <X aria-hidden="true" />
          </button>
        </span>;
      })}
      <input
        aria-activedescendant={option ? `${listId}-${option.discordId}` : undefined}
        aria-autocomplete="list"
        aria-controls={listId}
        aria-expanded={suggestions.length > 0}
        aria-label={copy('addRecipient')}
        autoComplete="off"
        disabled={disabled || full}
        maxLength={NOTIFICATION_ADMIN_SEARCH_MAX_CHARS * 4}
        placeholder={copy('recipientPlaceholder')}
        role="combobox"
        value={text}
        onChange={(event) => { setText(event.currentTarget.value); setActive(0); }}
        onPaste={(event) => { if (addPasted(event.clipboardData.getData('text'))) event.preventDefault(); }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setActive((index) => Math.min(index + 1, suggestions.length - 1)); }
          if (event.key === 'ArrowUp') { event.preventDefault(); setActive((index) => Math.max(index - 1, 0)); }
          if (event.key === 'Enter') {
            event.preventDefault();
            if (!addPasted(text) && option) add([option]);
          }
          if (event.key === 'Backspace' && text === '' && value.length > 0) onChange(value.slice(0, -1));
        }}
      />
    </div>
    {suggestions.length > 0 ? <div aria-labelledby={`${listId}-label`} className="c-notification-recipients__suggestions" id={listId} role="listbox">
      {suggestions.map((person) => <div
        key={person.discordId}
        aria-selected={person === option}
        className="c-notification-recipients__option"
        id={`${listId}-${person.discordId}`}
        role="option"
        onMouseDown={(event) => { event.preventDefault(); add([person]); }}
      >
        {person.displayName}<small>@{person.username}</small>
      </div>)}
    </div> : null}
    <span className="c-notification-form__hint c-notification-recipients__hint">
      <span>{copy('recipientHint')}</span>
      <span>{copy('recipientCount', { count: value.length })}</span>
    </span>
  </div>;
}
