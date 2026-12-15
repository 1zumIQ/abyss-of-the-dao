'use client';

import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { codePointLength } from '@daoyuan/schema/text';
import { useId, useRef, useState, type FormEvent } from 'react';
import { Plus } from 'lucide-react';
import useSWR from 'swr';
import { useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Input } from '@daoyuan/ui/input';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { Notice } from '@daoyuan/ui/notice';
import { Textarea } from '@daoyuan/ui/textarea';
import { MarkdownCodeEditor } from '@daoyuan/ui/text-code-editor/markdown';
import { MarkdownViewTabs, type MarkdownView } from '@daoyuan/ui/markdown-view-tabs';
import { NotificationPreview } from './notification-preview';
import './notification-form.css';
import {
  editNotificationCommandCodec,
  NOTIFICATION_LIMITS,
  sendNotificationCommandCodec,
  type AdminNotification,
  type NotificationOptionImage,
  type NotificationPoll,
  type NotificationRecipientRole,
  type SendNotificationCommand,
} from '@daoyuan/notifications/contracts';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';
import { messages } from './messages';
import { NotificationAdministrationClientError, type NotificationAdministrationClient } from './client';
import { useNotificationAdministration } from './host';
import { RecipientPicker, type PickedRecipient } from './recipient-picker';
import { useAdministrationNumberFormat } from './administration-list';

/** Who a new notification goes to: everyone, picked people, or everyone holding a role. */
type NotificationAudienceChoice = 'global' | 'people' | 'role';
const AUDIENCES = ['global', 'people', 'role'] as const;
const ROLES = ['moderator', 'admin'] as const;

function localDateTime(value: number | null): string {
  if (value === null) return '';
  const date = new Date(value);
  return new Date(value - date.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);
}

function optionImageText(polls: readonly NotificationPoll[]): Record<string, string> {
  return Object.fromEntries(polls.flatMap((poll) => poll.options.map((option) => [option.id, (option.images ?? []).map((image) => image.src).join('\n')])));
}

/** One URL per line; an unchanged source keeps its authored alt text. */
function parseOptionImages(text: string, previous: NotificationOptionImage[] | undefined): NotificationOptionImage[] | undefined {
  const altBySource = new Map((previous ?? []).map((image) => [image.src, image.alt]));
  const images = text.split('\n').map((line) => line.trim()).filter((line) => line.length > 0)
    .map((src) => ({ src, alt: altBySource.get(src) ?? '' }));
  return images.length > 0 ? images : undefined;
}

export function NotificationForm({ notification, initialAudience = 'global', onSaved, onCancel, onAccessFailure }: Readonly<{
  notification?: AdminNotification;
  /** The audience a new notification starts with. */
  initialAudience?: NotificationAudienceChoice;
  onSaved(notification: AdminNotification): void;
  onCancel(): void;
  onAccessFailure?(failure: 'loginRequired' | 'denied'): void;
}>) {
  const copy = useTranslations(messages);
  const number = useAdministrationNumberFormat();
  const { client, host: { FailureDetails } } = useNotificationAdministration();
  const { editNotification, loadNotification, failureDetails: notificationFailureDetails, sendNotification } = client;
  const formId = useId();
  const [view, setView] = useState<MarkdownView>('source');
  const [current, setCurrent] = useState(notification);
  const [title, setTitle] = useState(notification?.title ?? '');
  const [body, setBody] = useState(notification?.body ?? '');
  const bodyLength = codePointLength(body);
  const [polls, setPolls] = useState<NotificationPoll[]>(notification?.polls ?? []);
  const [imageText, setImageText] = useState<Record<string, string>>(() => optionImageText(notification?.polls ?? []));
  const [deadline, setDeadline] = useState(localDateTime(notification?.closesAt ?? null));
  const [audience, setAudience] = useState<NotificationAudienceChoice>(notification ? notification.audience === 'personal' ? 'people' : 'global' : initialAudience);
  const [recipients, setRecipients] = useState<readonly PickedRecipient[]>([]);
  const [role, setRole] = useState<NotificationRecipientRole>('moderator');
  // Role sizes and who the form sends as; a failure only hides them.
  const directory = useSWR(notification ? null : ['notification-administration', 'recipients', ''], () => client.loadRecipients(''), {
    refreshInterval: 0, shouldRetryOnError: false, revalidateOnFocus: false,
  });
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<'invalid' | 'noRecipients' | 'senderPaused' | 'unavailable' | 'loginRequired' | 'denied' | 'conflict' | 'retryHint' | 'saveRetryHint'
    | 'publishUnconfirmed' | 'saveUnconfirmed' | null>(null);
  // Request failures keep their facts for the copyable details; local validation has none.
  const [failureDetails, setFailureDetails] = useState<ReturnType<NotificationAdministrationClient['failureDetails']>>(null);
  const pendingCreate = useRef<ReturnType<typeof sendNotificationCommandCodec.encode> | null>(null);
  const pendingEdit = useRef<ReturnType<typeof editNotificationCommandCodec.encode> | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const ended = current?.closesAt !== null && current?.closesAt !== undefined && current.closesAt <= now;
  const frozen = busy || retrying;

  function updatePoll(index: number, update: Partial<NotificationPoll>) {
    setPolls((items) => items.map((poll, position) => position === index ? { ...poll, ...update } : poll));
  }

  function submit(event: FormEvent) {
    return runPromise(Effect.gen(function* () {
      event.preventDefault();
      if (busy) return;
      setBusy(true);
      setFailure(null);
      setFailureDetails(null);
      return yield* Effect.gen(function* () {
        const closesAt = polls.length
          ? current && deadline === localDateTime(current.closesAt)
            ? current.closesAt
            : new Date(deadline).getTime()
          : null;
        const content = {
          title,
          body,
          polls: polls.map((poll) => ({
            ...poll,
            options: poll.options.map((option) => ({ ...option, images: parseOptionImages(imageText[option.id] ?? '', option.images) })),
          })),
          closesAt,
        };
        let saved: AdminNotification;
        if (current) {
          pendingEdit.current ??= editNotificationCommandCodec.encode({ ...content, expectedContentRevision: current.contentRevision });
          saved = yield* awaitPort(editNotification(current.id, pendingEdit.current));
          pendingEdit.current = null;
        } else {
          if (!pendingCreate.current) {
            if (audience === 'people' && recipients.length === 0) { setFailure('noRecipients'); return; }
            // One batch ID per send intent: every copy shares it, and a retry reuses it.
            const command: SendNotificationCommand = {
              ...content,
              batchId: crypto.randomUUID(),
              audience: audience === 'global' ? { type: 'global' }
                : audience === 'people' ? { type: 'people', recipientDiscordIds: recipients.map((item) => item.discordId) }
                  : { type: 'role', role },
            };
            pendingCreate.current = sendNotificationCommandCodec.encode(command);
          }
          saved = (yield* awaitPort(sendNotification(pendingCreate.current))).first;
          pendingCreate.current = null;
          setRecipients([]);
        }
        setRetrying(false);
        onSaved(saved);
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          if (error instanceof NotificationAdministrationClientError) {
            if (onAccessFailure && (error.code === 'UNAUTHENTICATED' || error.code === 'FORBIDDEN')) {
              onAccessFailure(error.code === 'UNAUTHENTICATED' ? 'loginRequired' : 'denied');
              return;
            }
            const rejected = error.code === 'INVALID_REQUEST' || error.code === 'DEADLINE_CHANGE_NOT_ALLOWED' || error.code === 'INVALID_POLL_STRUCTURE'
              || error.code === 'SENDER_PAUSED';
            // These creation rejections occur before durable publication. A corrected
            // form is a new intent; uncertain outcomes keep theirs.
            if (!current && rejected) pendingCreate.current = null;
            if (current && (rejected || error.code === 'CONTENT_REVISION_CONFLICT' || error.code === 'FORBIDDEN' || error.code === 'UNAUTHENTICATED')) pendingEdit.current = null;
            setFailure(error.code === 'UNAUTHENTICATED' ? 'loginRequired'
              : error.code === 'FORBIDDEN' ? 'denied'
                : error.code === 'CONTENT_REVISION_CONFLICT' ? 'conflict'
                  : error.code === 'SENDER_PAUSED' ? 'senderPaused'
                  : error.outcomeUnknown ? current ? 'saveUnconfirmed' : 'publishUnconfirmed'
                    : rejected ? 'invalid' : current ? 'saveRetryHint' : 'retryHint');
            setFailureDetails(notificationFailureDetails(error, current ? 'edit_notification' : 'publish_notification'));
            setRetrying(pendingCreate.current !== null || pendingEdit.current !== null);
          } else setFailure('invalid');
        })),
        Effect.ensuring(Effect.sync(() => { setBusy(false); })),
      );
    }));
  }

  function reloadCurrent() {
    return runPromise(Effect.gen(function* () {
      const id = current?.id;
      if (!id) return;
      setBusy(true);
      yield* Effect.gen(function* () {
        const latest = yield* awaitPort(loadNotification(id));
        pendingCreate.current = null;
        pendingEdit.current = null;
        setRecipients([]);
        setRetrying(false);
        setCurrent(latest);
        setTitle(latest.title);
        setBody(latest.body);
        setPolls(latest.polls);
        setImageText(optionImageText(latest.polls));
        setDeadline(localDateTime(latest.closesAt));
        setAudience(latest.audience === 'personal' ? 'people' : 'global');
        setNow(Date.now());
        setFailure(null);
        setFailureDetails(null);
      }).pipe(
        Effect.catchDefect(Effect.fail),
        Effect.catch((error) => Effect.sync(() => {
          if (onAccessFailure && error instanceof NotificationAdministrationClientError && (error.code === 'UNAUTHENTICATED' || error.code === 'FORBIDDEN')) {
            onAccessFailure(error.code === 'UNAUTHENTICATED' ? 'loginRequired' : 'denied');
          } else {
            setFailure('unavailable');
            setFailureDetails(notificationFailureDetails(error, 'read_notification'));
          }
        })),
        Effect.ensuring(Effect.sync(() => { setBusy(false); })),
      );
    }));
  }

  const submitLabel = busy ? copy('saving') : retrying ? copy('retry') : current ? copy('save')
    : audience === 'people' ? copy('sendToPeople', { count: recipients.length })
      : audience === 'role' ? directory.data
        ? directory.data.roles[role] === 1
          ? copy(`sendToRoleOne.${role}`)
          : copy(`sendToRoleCount.${role}`, { count: directory.data.roles[role] })
        : copy(`sendToRole.${role}`)
        : copy('publishAnnouncement');
  const sender = directory.data?.sender;
  // The sender's name is set in bold inside the sentence, wherever the language places it.
  const sendsAs = sender ? copy('sendsAs', { name: '\u0000', kind: copy(`senderKind.${sender.kind}`) }).split('\u0000') : null;

  return (
    <form onSubmit={(event) => { void submit(event); }} className="c-notification-form">
      {failure ? <Notice
        action={current && !retrying ? <Button type="button" variant="outline" onClick={() => { void reloadCurrent(); }} disabled={busy}>{copy('loadCurrent')}</Button> : undefined}
        role="alert"
        tone="error"
      >
        <p>{copy(failure)}</p>
        {failureDetails ? <FailureDetails {...failureDetails} /> : null}
      </Notice> : null}
      <div className="c-notification-form__layout">
        <section className="c-panel c-notification-form__panel" aria-labelledby={`${formId}-content`}>
          <div className="c-panel__head">
            <h2 className="c-panel__title" id={`${formId}-content`}>{copy('content')}</h2>
            <span className="c-panel__meta">{copy('contentMeta')}</span>
          </div>
          <div className="c-panel__body c-notification-form__body">
            <fieldset disabled={frozen} className="c-notification-form__fields">
              <div className="c-notification-form__field">
                <label htmlFor={`${formId}-title`}>{copy('notificationTitle')}</label>
                <input
                  autoFocus
                  required
                  className="c-notification-form__input"
                  id={`${formId}-title`}
                  {...codePointLimit(NOTIFICATION_LIMITS.title)}
                  value={title}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </div>
            </fieldset>
            <div className="c-notification-form__field">
              <div className="c-notification-form__editor-toolbar">
                <span id={`${formId}-body-label`} className="c-notification-form__label">{copy('body')}</span>
                <MarkdownViewTabs label={copy('view')} value={view} views={['source', 'preview', 'split']} onChange={setView} />
              </div>
              <div className={`c-notification-form__workspace${view === 'split' ? ' c-notification-form__workspace--split' : ''}`}>
                {view !== 'preview' ? <MarkdownCodeEditor
                  className="c-notification-form__source"
                  value={body}
                  onChange={setBody}
                  disabled={frozen}
                  aria-labelledby={`${formId}-body-label`}
                  aria-describedby={`${formId}-body-hint ${formId}-body-count`}
                  aria-invalid={bodyLength > NOTIFICATION_LIMITS.body}
                /> : null}
                {view !== 'source' ? <NotificationPreview title={title} body={body} polls={polls} imageText={imageText} /> : null}
              </div>
              <div className="c-notification-form__hint-row">
                <span id={`${formId}-body-hint`}>{copy('markdownHint')}</span>
                <span id={`${formId}-body-count`}>{copy('bodyCount', { count: number(bodyLength), limit: number(NOTIFICATION_LIMITS.body) })}</span>
              </div>
            </div>
            {current && polls.length ? <p className="c-notification-form__hint">{copy('publishedPollsHint')}</p> : null}
            {polls.map((poll, index) => <fieldset key={poll.id} disabled={frozen} className="c-notification-form__poll">
              <legend>{copy('poll', { number: index + 1 })}</legend>
              <div className="c-notification-form__poll-heading">
                <label className="c-notification-form__field c-notification-form__question">
                  <span>{copy('question')}</span>
                  <Input required {...codePointLimit(NOTIFICATION_LIMITS.question)} value={poll.question} onChange={(event) => updatePoll(index, { question: event.target.value })} />
                </label>
                {!current ? <label className="c-notification-form__field">
                  <span>{copy('votingType')}</span>
                  <NativeSelect value={poll.type} onChange={(event) => updatePoll(index, { type: event.target.value === 'multiple' ? 'multiple' : 'single' })}><NativeSelectOption value="single">{copy('single')}</NativeSelectOption><NativeSelectOption value="multiple">{copy('multiple')}</NativeSelectOption></NativeSelect>
                </label> : <Badge variant="outline">{copy(poll.type)}</Badge>}
              </div>
              <div className="c-notification-form__options">
                {poll.options.map((option, optionIndex) => <div key={option.id} className="c-notification-form__option">
                  <div className="c-notification-form__option-row">
                    <span className="c-notification-form__option-number" aria-hidden="true">{optionIndex + 1}</span>
                    <Input aria-label={copy('option', { number: optionIndex + 1 })} required {...codePointLimit(NOTIFICATION_LIMITS.optionLabel)} value={option.label} onChange={(event) => updatePoll(index, { options: poll.options.map((item, position) => position === optionIndex ? { ...item, label: event.target.value } : item) })} />
                    {!current && poll.options.length > 2 ? <Button type="button" variant="ghost" size="sm" onClick={() => updatePoll(index, { options: poll.options.filter((item) => item.id !== option.id) })}>{copy('removeOption', { number: optionIndex + 1 })}</Button> : null}
                  </div>
                  <details className="c-disclosure c-notification-form__images" open={!!option.images?.length}>
                    <summary>{copy('images')}</summary>
                    <div className="c-disclosure__body">
                      <label className="c-notification-form__field">
                        <span>{copy('optionImages', { number: optionIndex + 1 })}</span>
                        <Textarea rows={2} {...codePointLimit(NOTIFICATION_LIMITS.optionImages * (NOTIFICATION_LIMITS.optionImageSrc + 1))} value={imageText[option.id] ?? ''} onChange={(event) => setImageText((currentText) => ({ ...currentText, [option.id]: event.target.value }))} />
                      </label>
                      <p className="c-notification-form__hint">{copy('imagesHint')}</p>
                    </div>
                  </details>
                </div>)}
              </div>
              {!current ? <div className="c-notification-form__poll-actions">
                <Button type="button" variant="outline" size="sm" disabled={poll.options.length >= NOTIFICATION_LIMITS.options} onClick={() => updatePoll(index, { options: [...poll.options, { id: crypto.randomUUID(), label: '' }] })}>{copy('addOption')}</Button>
                <Button type="button" variant="ghost" size="sm" onClick={() => setPolls((items) => items.filter((item) => item.id !== poll.id))}>{copy('removePoll')}</Button>
              </div> : null}
            </fieldset>)}
            {!current ? <Button
              className="c-notification-form__add-poll"
              type="button"
              variant="outline"
              size="sm"
              disabled={frozen || polls.length >= NOTIFICATION_LIMITS.polls}
              onClick={() => setPolls((items) => [...items, { id: crypto.randomUUID(), question: '', type: 'single', options: [{ id: crypto.randomUUID(), label: '' }, { id: crypto.randomUUID(), label: '' }] }])}
            ><Plus aria-hidden="true" />{copy('addPoll')}</Button> : null}
          </div>
        </section>
        <aside className="c-panel c-notification-form__panel c-notification-form__publication" aria-labelledby={`${formId}-settings`}>
          <div className="c-panel__head"><h2 className="c-panel__title" id={`${formId}-settings`}>{copy(current ? 'audience' : 'sendTo')}</h2></div>
          <div className="c-panel__body c-notification-form__aside">
            <fieldset disabled={frozen} className="c-notification-form__fields c-notification-form__aside">
              {!current ? <div aria-labelledby={`${formId}-settings`} className="c-notification-form__audiences" role="radiogroup">
                {AUDIENCES.map((choice) => <label key={choice} className="c-notification-form__audience" data-checked={audience === choice}>
                  <input type="radio" name={`${formId}-audience`} checked={audience === choice} onChange={() => setAudience(choice)} />
                  <span><strong>{copy(`audience.${choice}`)}</strong><span>{copy(`audienceHint.${choice}`)}</span></span>
                </label>)}
              </div> : <div className="c-notification-form__field">
                <p>{copy(audience === 'global' ? 'global' : 'personal')}</p>
                <p className="c-notification-form__hint">{copy('audienceFixed')}</p>
              </div>}
              {!current && audience === 'people' ? <RecipientPicker value={recipients} disabled={frozen} onChange={setRecipients} /> : null}
              {!current && audience === 'role' ? <div className="c-notification-form__field">
                <span className="c-notification-form__label" id={`${formId}-role`}>{copy('roleLabel')}</span>
                <div aria-labelledby={`${formId}-role`} className="c-segmented" role="group">
                  {ROLES.map((choice) => <button key={choice} aria-pressed={role === choice} className="c-segmented__item" type="button" onClick={() => setRole(choice)}>
                    {copy(`role.${choice}`)}{directory.data ? ` · ${number(directory.data.roles[choice])}` : ''}
                  </button>)}
                </div>
              </div> : null}
              {polls.length ? <div className="c-notification-form__field">
                <label htmlFor={`${formId}-deadline`}>{copy('deadline')}</label>
                <input
                  required
                  className="c-notification-form__input"
                  disabled={ended}
                  id={`${formId}-deadline`}
                  type="datetime-local"
                  value={deadline}
                  onChange={(event) => setDeadline(event.target.value)}
                />
                <span className="c-notification-form__hint-row"><span>{copy(ended ? 'ended' : 'deadlineHint')}</span></span>
              </div> : null}
              {!current && sendsAs ? <p className="c-notification-form__sends-as">
                {sendsAs[0]}<strong>{sender?.name}</strong>{sendsAs[1]}
              </p> : null}
            </fieldset>
            <div className="c-notification-form__actions">
              <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{copy('cancel')}</Button>
              <Button type="submit" disabled={busy}>{submitLabel}</Button>
            </div>
          </div>
        </aside>
      </div>
    </form>
  );
}
