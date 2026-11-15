'use client';

import { useId, useRef, useState, type FormEvent } from 'react';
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
import { messages } from './messages';
import { NotificationAdministrationClientError, type NotificationAdministrationClient } from './client';
import { useNotificationAdministration } from './host';
import { RecipientPicker, type PickedRecipient } from './recipient-picker';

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
  const { client, host: { FailureDetails } } = useNotificationAdministration();
  const { editNotification, loadNotification, failureDetails: notificationFailureDetails, sendNotification } = client;
  const formId = useId();
  const [view, setView] = useState<MarkdownView>('source');
  const [current, setCurrent] = useState(notification);
  const [title, setTitle] = useState(notification?.title ?? '');
  const [body, setBody] = useState(notification?.body ?? '');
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

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    setBusy(true);
    setFailure(null);
    setFailureDetails(null);
    try {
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
        saved = await editNotification(current.id, pendingEdit.current);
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
        saved = (await sendNotification(pendingCreate.current)).first;
        pendingCreate.current = null;
        setRecipients([]);
      }
      setRetrying(false);
      onSaved(saved);
    } catch (error) {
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
    } finally { setBusy(false); }
  }

  async function reloadCurrent() {
    const id = current?.id;
    if (!id) return;
    setBusy(true);
    try {
      const latest = await loadNotification(id);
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
    } catch (error) {
      if (onAccessFailure && error instanceof NotificationAdministrationClientError && (error.code === 'UNAUTHENTICATED' || error.code === 'FORBIDDEN')) {
        onAccessFailure(error.code === 'UNAUTHENTICATED' ? 'loginRequired' : 'denied');
      } else {
        setFailure('unavailable');
        setFailureDetails(notificationFailureDetails(error, 'read_notification'));
      }
    }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={(event) => { void submit(event); }} className="c-notification-form">
      <header className="c-notification-form__heading">
        <div>
          <h2>{copy(current ? 'editHeading' : 'new')}</h2>
          <p className="c-notification-form__hint">{copy('contentHint')}</p>
        </div>
        <Button type="button" variant="ghost" disabled={busy} onClick={onCancel}>{copy('back')}</Button>
      </header>
      {failure ? <Notice
        action={current && !retrying ? <Button type="button" variant="outline" onClick={() => { void reloadCurrent(); }} disabled={busy}>{copy('loadCurrent')}</Button> : undefined}
        role="alert"
        tone="error"
      >
        <p>{copy(failure)}</p>
        {failureDetails ? <FailureDetails {...failureDetails} /> : null}
      </Notice> : null}
      <div className="c-notification-form__layout">
        <div className="c-notification-form__main">
          <section className="c-notification-form__panel" aria-labelledby={`${formId}-content`}>
            <h3 id={`${formId}-content`}>{copy('content')}</h3>
            <fieldset disabled={frozen} className="c-notification-form__fields">
              <label className="c-notification-form__field">
                <span>{copy('notificationTitle')}</span>
                <Input autoFocus required maxLength={NOTIFICATION_LIMITS.title} value={title} onChange={(event) => setTitle(event.target.value)} />
              </label>
            </fieldset>
            <div className="c-notification-form__editor-toolbar">
              <span id={`${formId}-body-label`} className="c-notification-form__label">{copy('body')}</span>
              <MarkdownViewTabs label={copy('view')} value={view} views={['source', 'preview', 'split']} onChange={setView} />
            </div>
            <div className={`c-notification-form__workspace${view === 'split' ? ' c-notification-form__workspace--split' : ''}`}>
              {view !== 'preview' ? <div className="c-notification-form__source">
                <MarkdownCodeEditor
                  value={body}
                  onChange={setBody}
                  disabled={frozen}
                  aria-labelledby={`${formId}-body-label`}
                  aria-describedby={`${formId}-body-hint ${formId}-body-count`}
                  aria-invalid={body.length > NOTIFICATION_LIMITS.body}
                />
                <div className="c-notification-form__editor-meta">
                  <span id={`${formId}-body-hint`}>{copy('markdownHint')}</span>
                  <span id={`${formId}-body-count`}>{copy('bodyCount', { count: body.length, limit: NOTIFICATION_LIMITS.body })}</span>
                </div>
              </div> : null}
              {view !== 'source' ? <NotificationPreview title={title} body={body} polls={polls} imageText={imageText} /> : null}
            </div>
          </section>
          <section className="c-notification-form__panel" aria-labelledby={`${formId}-polls`}>
            <div className="c-notification-form__section-heading">
              <div>
                <h3 id={`${formId}-polls`}>{copy('pollsHeading')}</h3>
                <p className="c-notification-form__hint">{copy(current ? 'publishedPollsHint' : 'pollsHint')}</p>
              </div>
              {!current ? <Button type="button" variant="outline" disabled={frozen || polls.length >= NOTIFICATION_LIMITS.polls} onClick={() => setPolls((items) => [...items, { id: crypto.randomUUID(), question: '', type: 'single', options: [{ id: crypto.randomUUID(), label: '' }, { id: crypto.randomUUID(), label: '' }] }])}>{copy('addPoll')}</Button> : null}
            </div>
            {polls.length === 0 ? <p className="c-empty-note">{copy('noPolls')}</p> : null}
            {polls.map((poll, index) => <fieldset key={poll.id} disabled={frozen} className="c-notification-form__poll">
              <legend>{copy('poll', { number: index + 1 })}</legend>
              <div className="c-notification-form__poll-heading">
                <label className="c-notification-form__field c-notification-form__question">
                  <span>{copy('question')}</span>
                  <Input required maxLength={NOTIFICATION_LIMITS.question} value={poll.question} onChange={(event) => updatePoll(index, { question: event.target.value })} />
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
                    <Input aria-label={copy('option', { number: optionIndex + 1 })} required maxLength={NOTIFICATION_LIMITS.optionLabel} value={option.label} onChange={(event) => updatePoll(index, { options: poll.options.map((item, position) => position === optionIndex ? { ...item, label: event.target.value } : item) })} />
                    {!current && poll.options.length > 2 ? <Button type="button" variant="ghost" size="sm" onClick={() => updatePoll(index, { options: poll.options.filter((item) => item.id !== option.id) })}>{copy('removeOption', { number: optionIndex + 1 })}</Button> : null}
                  </div>
                  <details className="c-disclosure c-notification-form__images" open={!!option.images?.length}>
                    <summary>{copy('images')}</summary>
                    <div className="c-disclosure__body">
                      <label className="c-notification-form__field">
                        <span>{copy('optionImages', { number: optionIndex + 1 })}</span>
                        <Textarea rows={2} maxLength={NOTIFICATION_LIMITS.optionImages * (NOTIFICATION_LIMITS.optionImageSrc + 1)} value={imageText[option.id] ?? ''} onChange={(event) => setImageText((currentText) => ({ ...currentText, [option.id]: event.target.value }))} />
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
          </section>
        </div>
        <aside className="c-notification-form__publication" aria-labelledby={`${formId}-settings`}>
          <section className="c-notification-form__panel">
            <h3 id={`${formId}-settings`}>{copy('settings')}</h3>
            <fieldset disabled={frozen} className="c-notification-form__fields">
              {!current ? <fieldset className="c-notification-form__audiences">
                <legend className="c-notification-form__label">{copy('audience')}</legend>
                {AUDIENCES.map((choice) => <label key={choice} className="c-notification-form__audience" data-checked={audience === choice}>
                  <input type="radio" name={`${formId}-audience`} checked={audience === choice} onChange={() => setAudience(choice)} />
                  <span><strong>{copy(`audience.${choice}`)}</strong><span>{copy(`audienceHint.${choice}`)}</span></span>
                </label>)}
              </fieldset> : <div className="c-notification-form__field"><span className="c-notification-form__label">{copy('audience')}</span><p>{copy(audience === 'global' ? 'global' : 'personal')}</p></div>}
              <p className="c-notification-form__hint">{copy(current ? 'audienceFixed' : audience === 'global' ? 'globalSummary' : 'personalSummary')}</p>
              {!current && audience === 'people' ? <RecipientPicker value={recipients} disabled={frozen} onChange={setRecipients} /> : null}
              {!current && audience === 'role' ? <div className="c-notification-form__field">
                <span className="c-notification-form__label" id={`${formId}-role`}>{copy('roleLabel')}</span>
                <div aria-labelledby={`${formId}-role`} className="c-segmented" role="group">
                  {ROLES.map((choice) => <button key={choice} aria-pressed={role === choice} className="c-segmented__item" type="button" onClick={() => setRole(choice)}>
                    {copy(`role.${choice}`)}{directory.data ? ` · ${directory.data.roles[choice]}` : ''}
                  </button>)}
                </div>
              </div> : null}
              {!current && directory.data ? <p className="c-notification-form__hint">{copy('sendsAs', { name: directory.data.sender.name })}</p> : null}
              {polls.length ? <label className="c-notification-form__field">
                <span>{copy('deadline')}</span>
                <Input type="datetime-local" required value={deadline} disabled={ended} onChange={(event) => setDeadline(event.target.value)} />
                <span className="c-notification-form__hint">{copy(ended ? 'ended' : 'deadlineHint')}</span>
              </label> : null}
            </fieldset>
            {!current ? <p className="c-notification-form__publish-hint">{copy('settingsHint')}</p> : null}
            <div className="c-notification-form__actions">
              <Button type="submit" disabled={busy}>{busy ? copy('saving') : retrying ? copy('retry') : current ? copy('save')
                : audience === 'people' ? copy('sendToPeople', { count: recipients.length })
                  : audience === 'role' ? copy(`sendToRole.${role}`)
                    : copy('publish')}</Button>
              <Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{copy('cancel')}</Button>
            </div>
          </section>
        </aside>
      </div>
    </form>
  );
}
