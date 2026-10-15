'use client';

import { useRef, useState, type FormEvent } from 'react';
import { useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';
import { Markdown } from '@daoyuan/ui/markdown';
import {
  createNotificationCommandCodec,
  editNotificationCommandCodec,
  NOTIFICATION_LIMITS,
  type AdminNotification,
  type CreateNotificationCommand,
  type NotificationOptionImage,
  type NotificationPoll,
} from '@daoyuan/notifications/contracts';
import { messages } from './messages';
import { editNotification, loadNotification, NotificationAdministrationClientError, publishNotification } from './client';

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

export function NotificationForm({ notification, onSaved, onCancel }: Readonly<{
  notification?: AdminNotification;
  onSaved(notification: AdminNotification): void;
  onCancel(): void;
}>) {
  const copy = useTranslations(messages);
  const [current, setCurrent] = useState(notification);
  const [title, setTitle] = useState(notification?.title ?? '');
  const [body, setBody] = useState(notification?.body ?? '');
  const [polls, setPolls] = useState<NotificationPoll[]>(notification?.polls ?? []);
  const [imageText, setImageText] = useState<Record<string, string>>(() => optionImageText(notification?.polls ?? []));
  const [deadline, setDeadline] = useState(localDateTime(notification?.closesAt ?? null));
  const [audience, setAudience] = useState<'global' | 'personal'>(notification?.audience ?? 'global');
  const [recipient, setRecipient] = useState('');
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<'invalid' | 'unavailable' | 'loginRequired' | 'denied' | 'conflict' | 'alreadyExists' | 'retryHint' | 'saveRetryHint' | null>(null);
  const pendingCreate = useRef<ReturnType<typeof createNotificationCommandCodec.encode> | null>(null);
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
          const command: CreateNotificationCommand = {
            ...content,
            notificationId: crypto.randomUUID(),
            audience: audience === 'global' ? { type: 'global' } : { type: 'personal', recipientDiscordId: recipient.trim() },
          };
          pendingCreate.current = createNotificationCommandCodec.encode(command);
        }
        saved = await publishNotification(pendingCreate.current);
        pendingCreate.current = null;
        setRecipient('');
        setRetrying(false);
      }
      setRetrying(false);
      onSaved(saved);
    } catch (error) {
      if (error instanceof NotificationAdministrationClientError) {
        const rejected = error.code === 'INVALID_REQUEST' || error.code === 'DEADLINE_CHANGE_NOT_ALLOWED' || error.code === 'INVALID_POLL_STRUCTURE';
        // These creation rejections occur before durable publication. A corrected
        // form is a new intent; uncertain transport/discovery outcomes keep theirs.
        if (!current && rejected) pendingCreate.current = null;
        if (current && (rejected || error.code === 'CONTENT_REVISION_CONFLICT' || error.code === 'FORBIDDEN' || error.code === 'UNAUTHENTICATED')) pendingEdit.current = null;
        setFailure(error.code === 'UNAUTHENTICATED' ? 'loginRequired'
          : error.code === 'FORBIDDEN' ? 'denied'
            : error.code === 'CONTENT_REVISION_CONFLICT' ? 'conflict'
              : error.code === 'CREATE_INTENT_CONFLICT' ? 'alreadyExists'
                : rejected ? 'invalid' : current ? 'saveRetryHint' : 'retryHint');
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
      setRecipient('');
      setRetrying(false);
      setCurrent(latest);
      setTitle(latest.title);
      setBody(latest.body);
      setPolls(latest.polls);
      setImageText(optionImageText(latest.polls));
      setDeadline(localDateTime(latest.closesAt));
      setAudience(latest.audience);
      setNow(Date.now());
      setFailure(null);
    } catch { setFailure('unavailable'); }
    finally { setBusy(false); }
  }

  return (
    <form onSubmit={(event) => { void submit(event); }} className="l-stack l-stack--lg">
      <h2>{copy(current ? 'editHeading' : 'new')}</h2>
      {failure ? <p role="alert">{copy(failure)}</p> : null}
      {failure && current && !retrying ? <Button type="button" variant="outline" onClick={() => { void reloadCurrent(); }} disabled={busy}>{copy('loadCurrent')}</Button> : null}
      <fieldset disabled={frozen} className="l-stack">
        <label className="l-stack">{copy('notificationTitle')}<Input required maxLength={NOTIFICATION_LIMITS.title} value={title} onChange={(event) => setTitle(event.target.value)} /></label>
        <label className="l-stack">{copy('body')}<Textarea maxLength={NOTIFICATION_LIMITS.body} value={body} onChange={(event) => setBody(event.target.value)} /></label>
        <section aria-label={copy('preview')}><h3>{copy('preview')}</h3><Markdown source={body} skipHtml={true} /></section>
        {!current ? <>
          <label className="l-stack">{copy('audience')}<select value={audience} onChange={(event) => setAudience(event.target.value === 'personal' ? 'personal' : 'global')}><option value="global">{copy('global')}</option><option value="personal">{copy('personal')}</option></select></label>
          {audience === 'personal' ? <label className="l-stack">{copy('recipient')}<Input required inputMode="numeric" autoComplete="off" pattern="[0-9]{17,20}" value={recipient} onChange={(event) => setRecipient(event.target.value)} /><span>{copy('recipientHint')}</span></label> : null}
        </> : null}
        {polls.map((poll, index) => <fieldset key={poll.id} className="l-stack">
          <legend>{copy('poll', { number: index + 1 })}</legend>
          <label className="l-stack">{copy('question')}<Input required maxLength={NOTIFICATION_LIMITS.question} value={poll.question} onChange={(event) => updatePoll(index, { question: event.target.value })} /></label>
          {!current ? <label>{copy('votingType')}<select value={poll.type} onChange={(event) => updatePoll(index, { type: event.target.value === 'multiple' ? 'multiple' : 'single' })}><option value="single">{copy('single')}</option><option value="multiple">{copy('multiple')}</option></select></label> : null}
          {poll.options.map((option, optionIndex) => <div key={option.id} className="l-stack">
            <label>{copy('option', { number: optionIndex + 1 })}<Input required maxLength={NOTIFICATION_LIMITS.optionLabel} value={option.label} onChange={(event) => updatePoll(index, { options: poll.options.map((item, position) => position === optionIndex ? { ...item, label: event.target.value } : item) })} /></label>
            <label>{copy('optionImages', { number: optionIndex + 1 })}<Textarea rows={2} maxLength={NOTIFICATION_LIMITS.optionImages * (NOTIFICATION_LIMITS.optionImageSrc + 1)} value={imageText[option.id] ?? ''} onChange={(event) => setImageText((currentText) => ({ ...currentText, [option.id]: event.target.value }))} /></label>
            {!current && poll.options.length > 2 ? <Button type="button" variant="outline" onClick={() => updatePoll(index, { options: poll.options.filter((item) => item.id !== option.id) })}>{copy('removeOption', { number: optionIndex + 1 })}</Button> : null}
          </div>)}
          {!current ? <><Button type="button" variant="outline" disabled={poll.options.length >= NOTIFICATION_LIMITS.options} onClick={() => updatePoll(index, { options: [...poll.options, { id: crypto.randomUUID(), label: '' }] })}>{copy('addOption')}</Button><Button type="button" variant="outline" onClick={() => setPolls((items) => items.filter((item) => item.id !== poll.id))}>{copy('removePoll')}</Button></> : null}
        </fieldset>)}
        {!current ? <Button type="button" variant="outline" disabled={polls.length >= NOTIFICATION_LIMITS.polls} onClick={() => setPolls((items) => [...items, { id: crypto.randomUUID(), question: '', type: 'single', options: [{ id: crypto.randomUUID(), label: '' }, { id: crypto.randomUUID(), label: '' }] }])}>{copy('addPoll')}</Button> : null}
        {polls.length ? <label className="l-stack">{copy('deadline')}<Input type="datetime-local" required value={deadline} disabled={ended} onChange={(event) => setDeadline(event.target.value)} />{ended ? <span>{copy('ended')}</span> : null}</label> : null}
      </fieldset>
      <div className="l-stack"><Button type="submit" disabled={busy}>{copy(busy ? 'saving' : retrying ? 'retry' : current ? 'save' : 'publish')}</Button><Button type="button" variant="outline" disabled={busy} onClick={onCancel}>{copy('back')}</Button></div>
    </form>
  );
}
