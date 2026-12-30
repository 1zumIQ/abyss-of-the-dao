'use client';

import type { ScriptEntryV1 } from '@daoyuan/domain/entry-content/kind-content';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { entryFieldLabel, switchLabel } from '@daoyuan/release-presentation/domain/entry-fields';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { SafeMarkdown } from '@daoyuan/release-presentation/ui/SafeMarkdown';
import { CodeViewer, useSourceFacts } from '@daoyuan/ui/code-viewer';
import { EyeOff } from 'lucide-react';
import { useMemo } from 'react';

import { EntryModalFrame, type PreviewFrameProps } from './EntryModalFrame';
import { DefaultSwitchBadge, Fact, FactsPanel, Fold, Section, SourceFold } from './entry-parts';
import styles from './entry-preview.module.css';

const NO_IMAGES: readonly string[] = [];

function ScriptData({ data }: Readonly<{ data: ScriptEntryV1['data'] }>) {
  const { locale } = useLocale();
  const source = useMemo(() => JSON.stringify(data, null, 2), [data]);
  return <SourceFold name={entryFieldLabel('/data', locale)} source={source} format="JSON" />;
}

/** Tavern Helper shows a script's buttons and exports it whole unless its author turned that off. */
function ScriptSettings({ script }: Readonly<{ script: ScriptEntryV1 }>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  const settings = [
    [t('script_buttons_shown'), script.button.enabled],
    [t('script_export_data'), script.export_with.data],
    [t('script_export_buttons'), script.export_with.button],
  ] as const;
  if (settings.every(([, on]) => on)) return null;
  return (
    <Fold
      name={t('script_settings')}
      hint={settings.filter(([, on]) => !on).map(([label, on]) => `${label} ${switchLabel(on, locale)}`).join(' · ')}
    >
      <FactsPanel columns={3}>
        {settings.map(([label, on]) => <Fact key={label} label={label}>{switchLabel(on, locale)}</Fact>)}
      </FactsPanel>
    </Fold>
  );
}

/**
 * A Tavern Helper script: the author's notes, its buttons and its code. Code and data are only ever escaped text,
 * and the notes are Markdown without images or raw HTML. Nothing here evaluates, frames or links the script.
 */
export function ScriptEntryBody({ fragmentIdPrefix, script }: Readonly<{ fragmentIdPrefix: string; script: ScriptEntryV1 }>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  const facts = useSourceFacts('JavaScript', script.content);
  return (
    <>
      {script.info.trim() === '' ? null : (
        <Section title={entryFieldLabel('/info', locale)}>
          <SafeMarkdown allowedImageUrls={NO_IMAGES} fragmentIdPrefix={fragmentIdPrefix} source={script.info} />
        </Section>
      )}
      {script.button.buttons.length === 0 ? null : (
        <Section title={entryFieldLabel('/button', locale)}>
          <ul className={styles.buttons}>
            {/* Native button names may repeat; the list position is their identity. */}
            {script.button.buttons.map(({ name, visible }, index) => (
              <li data-hidden={visible ? undefined : ''} key={index}>
                {visible ? name : <><EyeOff aria-hidden="true" />{`${name} · ${t('script_button_hidden')}`}</>}
              </li>
            ))}
          </ul>
        </Section>
      )}
      <ScriptSettings script={script} />
      {Object.keys(script.data).length === 0 ? null : <ScriptData data={script.data} />}
      <CodeViewer
        className={styles.code}
        name={entryFieldLabel('/content', locale)}
        meta={facts}
        source={script.content}
        language="javascript"
      />
    </>
  );
}

export function ScriptEntryModal({ fragmentIdPrefix, script, ...frame }: PreviewFrameProps & Readonly<{
  fragmentIdPrefix: string;
  script: ScriptEntryV1;
}>) {
  return (
    <EntryModalFrame
      {...frame}
      kind="script"
      size="code"
      title={script.name}
      badges={<DefaultSwitchBadge on={script.enabled} />}
    >
      <ScriptEntryBody fragmentIdPrefix={fragmentIdPrefix} script={script} />
    </EntryModalFrame>
  );
}
