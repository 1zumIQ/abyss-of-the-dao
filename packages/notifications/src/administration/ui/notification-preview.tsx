'use client';

import { useTranslations } from '@daoyuan/i18n/react';
import { memo } from 'react';
import { Markdown } from '@daoyuan/ui/markdown';
import { notificationOptionImageSchema, type NotificationPoll } from '@daoyuan/notifications/contracts';
import { messages } from './messages';

const NotificationBody = memo(Markdown);

export function NotificationPreview({ title, body, polls }: Readonly<{
  title: string;
  body: string;
  /** Polls with the images their lines name now. */
  polls: readonly NotificationPoll[];
}>) {
  const copy = useTranslations(messages);
  return <section className="c-notification-form__preview" aria-label={copy('preview')}>
    <div className="c-notification-form__preview-label">{copy('preview')}</div>
    <p className="c-notification-form__hint">{copy('previewHint')}</p>
    <article className="c-notification-form__preview-card">
      <h3 className="c-notification-form__preview-title">{title.trim() || copy('untitled')}</h3>
      {body.trim() ? <NotificationBody source={body} skipHtml={true} /> : <p className="c-notification-form__hint">{copy('emptyBody')}</p>}
      {polls.map((poll, index) => <fieldset key={poll.id} className="c-notification-form__preview-poll" disabled>
        <legend>{poll.question.trim() || copy('poll', { number: index + 1 })}</legend>
        <p className="c-notification-form__hint">{copy(poll.type)}</p>
        {poll.options.map((option, optionIndex) => <div key={option.id} className="c-notification-form__preview-option">
          <label className="c-notification-form__preview-choice">
            <input type={poll.type === 'single' ? 'radio' : 'checkbox'} name={`preview-${poll.id}`} />
            <span>{option.label.trim() || copy('option', { number: optionIndex + 1 })}</span>
          </label>
          <div className="c-notification-form__preview-images">
            {/* A source publishing would reject shows no image, and is never requested. */}
            {(option.images ?? []).filter((image) => notificationOptionImageSchema.safeParse(image).success)
              .map((image, imageIndex) => <img key={`${imageIndex}-${image.src}`} src={image.src} alt={image.alt} loading="lazy" referrerPolicy="no-referrer" />)}
          </div>
        </div>)}
      </fieldset>)}
    </article>
  </section>;
}
