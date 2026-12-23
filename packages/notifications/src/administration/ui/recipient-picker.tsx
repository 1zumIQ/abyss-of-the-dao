'use client';

import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { useId, useState } from 'react';
import useSWR from 'swr';
import { X } from 'lucide-react';
import * as Effect from 'effect/Effect';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { useTranslations } from '@daoyuan/i18n/react';
import { NOTIFICATION_ADMIN_SEARCH_MAX_CHARS, NOTIFICATION_SEND_RECIPIENT_LIMIT, discordIdSchema } from '@daoyuan/notifications/contracts';

import { AdministrationPersonCover, useAdministrationNumberFormat } from './administration-list';
import { useNotificationAdministration } from './host';
import { messages } from './messages';

/** A picked recipient: a profile found by name, or a Discord ID pasted as is. */
export type PickedRecipient = Readonly<{ discordId: string; publisherId: string | null; displayName: string | null; username: string | null }>;

/** The Discord IDs in pasted text, or null when it holds anything else. */
function readDiscordIds(text: string): string[] | null {
  const ids = text.trim().split(/[\s,]+/u);
  return ids.every((id) => discordIdSchema.safeParse(id).success) ? ids : null;
}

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
  const number = useAdministrationNumberFormat();
  const { client } = useNotificationAdministration();
  const listId = useId();
  const [text, setText] = useState('');
  const [search, setSearch] = useState('');
  const [active, setActive] = useState(0);
  // The highlight follows the arrow keys; a pointer has its own hover.
  const [navigated, setNavigated] = useState(false);
  useScopedEffect(
    () => Effect.sleep(SEARCH_DELAY_MILLISECONDS).pipe(Effect.andThen(Effect.sync(() => setSearch(text.trim())))),
    [text],
  );
  const directory = useSWR(
    search === '' || readDiscordIds(search) !== null ? null : ['notification-administration', 'recipients', search],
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
    setNavigated(false);
  }

  function addPasted(raw: string): boolean {
    const ids = readDiscordIds(raw);
    if (ids === null) return false;
    add(ids.map((discordId) => ({ discordId, publisherId: null, displayName: null, username: null })));
    return true;
  }

  const option = suggestions[Math.min(active, suggestions.length - 1)];
  return <div className="c-notification-form__field">
    <span className="c-notification-form__label" id={`${listId}-label`}>{copy('recipients')}</span>
    <div className="c-notification-recipients" aria-disabled={disabled}>
      {value.map((recipient) => {
        const name = recipient.displayName ?? recipient.discordId;
        return <span key={recipient.discordId} className="c-notification-recipients__person" title={recipient.username ? `@${recipient.username}` : undefined}>
          <AdministrationPersonCover name={name} size="xs" toneKey={recipient.publisherId ?? recipient.discordId} />
          <span className="c-notification-recipients__name">{name}</span>
          <button aria-label={copy('removeRecipient', { name })} className="c-notification-recipients__remove" disabled={disabled} type="button" onClick={() => onChange(value.filter((item) => item.discordId !== recipient.discordId))}>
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
        {...codePointLimit(NOTIFICATION_ADMIN_SEARCH_MAX_CHARS)}
        placeholder={copy('recipientPlaceholder')}
        role="combobox"
        value={text}
        onChange={(event) => { setText(event.currentTarget.value); setActive(0); setNavigated(false); }}
        onPaste={(event) => { if (addPasted(event.clipboardData.getData('text'))) event.preventDefault(); }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown') { event.preventDefault(); setNavigated(true); if (navigated) setActive((index) => Math.min(index + 1, suggestions.length - 1)); }
          if (event.key === 'ArrowUp') { event.preventDefault(); setNavigated(true); setActive((index) => Math.max(index - 1, 0)); }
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
        data-active={navigated && person === option}
        id={`${listId}-${person.discordId}`}
        role="option"
        onMouseDown={(event) => { event.preventDefault(); add([person]); }}
      >
        <AdministrationPersonCover name={person.displayName} size="sm" toneKey={person.publisherId} />
        {person.displayName}<small>@{person.username}</small>
      </div>)}
    </div> : null}
    <span className="c-notification-form__hint-row">
      <span>{copy('recipientHint')}</span>
      <span>{copy(value.length === 1 ? 'recipientCountOne' : 'recipientCount', { count: number(value.length) })}</span>
    </span>
  </div>;
}
