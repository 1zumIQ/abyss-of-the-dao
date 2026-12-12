'use client';

import type { ReactNode } from 'react';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { formatBytes } from '@daoyuan/release-presentation/domain/format-bytes';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { SafeMarkdown } from './SafeMarkdown';

const utf8Encoder = new TextEncoder();

export type ScriptEntryDetailsValue = Readonly<{
  name: string;
  enabled: boolean;
  content: string;
  info: string;
  button: Readonly<{
    enabled: boolean;
    buttons: readonly Readonly<{ name: string; visible: boolean }>[];
  }>;
  /** Shown as formatted JSON. */
  data: Readonly<Record<string, unknown>>;
  export_with: Readonly<{ data: boolean; button: boolean }>;
}>;

/**
 * Read-only Tavern Helper script body shared by Registry and Review. Code and
 * data are escaped React text and author notes use sanitized Markdown without
 * images or raw HTML. Nothing here evaluates, frames or links the script.
 * Callers render the name and default switch in their own modal header.
 */
export function ScriptEntryDetails({
  children,
  fragmentIdPrefix,
  script,
}: Readonly<{
  /** Extra caller-owned rows for the detailed settings list, such as the entry ID. */
  children?: ReactNode;
  fragmentIdPrefix: string;
  script: ScriptEntryDetailsValue;
}>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  const onOff = (value: boolean) => (value ? t('on') : t('off'));
  return (
    <div className="c-pub-entry-detail" data-entry-kind="script">
      <p className="c-workshop-notice" data-tone="neutral">{t('script_shown_as_text')}</p>
      {script.info.length > 0 ? (
        <div className="c-pub-entry-detail__field">
          <h2>{t('script_info')}</h2>
          <SafeMarkdown
            allowedImageUrls={[]}
            className="c-workshop-modal__markdown"
            fragmentIdPrefix={fragmentIdPrefix}
            source={script.info}
          />
        </div>
      ) : null}
      <div className="c-pub-entry-detail__field">
        <h2>
          {t('script_code_value', {
            value1: formatBytes(utf8Encoder.encode(script.content).byteLength, locale),
          })}
        </h2>
        <pre className="c-pub-content__source"><code>{script.content}</code></pre>
      </div>
      <div className="c-pub-entry-detail__field">
        <h2>{t('script_buttons')}</h2>
        {script.button.buttons.length === 0 ? (
          <p>{t('script_no_buttons')}</p>
        ) : (
          <ul className="c-pub-chip-row">
            {script.button.buttons.map((button, index) => (
              // Native button names may repeat; the list position is their identity.
              <li className="c-pub-chip" key={index}>
                {button.visible ? button.name : `${button.name} · ${t('script_button_hidden')}`}
              </li>
            ))}
          </ul>
        )}
      </div>
      <div className="c-pub-entry-detail__field">
        <h2>{t('script_data')}</h2>
        <pre className="c-pub-content__source"><code>{JSON.stringify(script.data, null, 2)}</code></pre>
      </div>
      <details className="c-pub-entry-detail__settings">
        <summary>{t('detailed_settings')}</summary>
        <dl className="c-facts">
          {children}
          <div className="c-facts__row">
            <dt>{t('script_buttons_shown')}</dt>
            <dd>{onOff(script.button.enabled)}</dd>
          </div>
          <div className="c-facts__row">
            <dt>{t('script_export_data')}</dt>
            <dd>{onOff(script.export_with.data)}</dd>
          </div>
          <div className="c-facts__row">
            <dt>{t('script_export_buttons')}</dt>
            <dd>{onOff(script.export_with.button)}</dd>
          </div>
        </dl>
      </details>
    </div>
  );
}
