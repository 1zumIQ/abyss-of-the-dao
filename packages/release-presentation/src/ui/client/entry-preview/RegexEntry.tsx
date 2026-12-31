'use client';

import { useScopedEffect } from '@daoyuan/effect-kit/react';
import type { RegexEntryV1 } from '@daoyuan/domain/entry-content/kind-content';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { entryFieldLabel, listPhrase } from '@daoyuan/release-presentation/domain/entry-fields';
import { formatDepthRange } from '@daoyuan/release-presentation/domain/format-depth-range';
import { regexEffectLabel, regexPlacementLabel } from '@daoyuan/release-presentation/domain/regex-facts';
import {
  readRegexPattern,
  readRegexReplacement,
  type RegexPattern,
} from '@daoyuan/release-presentation/domain/regex-pattern';
import { isMarkup, isMinified, tidyMarkup } from '@daoyuan/release-presentation/domain/replacement-markup';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { CodeViewer, CodeViewerTool, useSourceFacts } from '@daoyuan/ui/code-viewer';
import * as Effect from 'effect/Effect';
import { AlignRight } from 'lucide-react';
import { useCallback, useMemo, useState } from 'react';

import { EntryModalFrame, type PreviewFrameProps } from './EntryModalFrame';
import { DefaultSwitchBadge, Fact, FactsPanel } from './entry-parts';
import styles from './entry-preview.module.css';

/** The longest pattern whose parts are told apart, which takes an element for each; a longer one is plain code. */
const MARKED_PATTERN_LENGTH = 8 * 1024;

/** The tidied form of markup, once its formatter has loaded and run; null until then, or when it helps no one. */
function useTidyMarkup(source: string, wanted: boolean): string | null {
  const [tidied, setTidied] = useState<Readonly<{ source: string; result: string | null }> | null>(null);
  useScopedEffect(() => (wanted ? tidyMarkup(source).pipe(
    Effect.flatMap((result) => Effect.sync(() => setTidied({ source, result }))),
    // The author's text is a complete presentation; a formatter that cannot load or read it only leaves a record.
    Effect.catch((error) => Effect.sync(() => { console.warn('The replacement could not be formatted.', error); })),
  ) : undefined), [source, wanted]);
  return tidied?.source === source ? tidied.result : null;
}

function Replacement({ groups, source }: Readonly<{ groups: RegexPattern['groups']; source: string }>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  const markup = useMemo(() => isMarkup(source), [source]);
  const minified = useMemo(() => markup && isMinified(source), [markup, source]);
  const [showsTidied, setShowsTidied] = useState(true);
  const tidied = useTidyMarkup(source, minified);
  const meta = useSourceFacts(markup ? 'HTML' : null, source, minified ? { countLines: false } : undefined);
  const markLine = useCallback((line: string) => readRegexReplacement(line, groups), [groups]);
  const name = entryFieldLabel('/replaceString', locale);
  if (source === '') {
    return <CodeViewer className={styles.code} name={name} source="" copySource={null}><p className={styles.empty}>{t('removes_match')}</p></CodeViewer>;
  }
  return (
    <CodeViewer
      className={styles.code}
      name={name}
      meta={meta}
      source={showsTidied && tidied !== null ? tidied : source}
      copySource={source}
      language={markup ? 'html' : undefined}
      markLine={markLine}
      actions={tidied === null ? null : (
        <CodeViewerTool aria-pressed={showsTidied} onClick={() => setShowsTidied(!showsTidied)}>
          <AlignRight aria-hidden="true" /><span>{t('tidy_markup')}</span>
        </CodeViewerTool>
      )}
    />
  );
}

/** What a Regex applies to and changes, its pattern with numbered capture groups, and what it puts in their place. */
export function RegexEntryBody({ regex }: Readonly<{ regex: RegexEntryV1 }>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  const { groups, tokens } = useMemo(() => readRegexPattern(regex.findRegex), [regex.findRegex]);
  return (
    <>
      <FactsPanel columns={4}>
        <Fact label={entryFieldLabel('/placement', locale)}>
          {listPhrase(regex.placement.map((placement) => regexPlacementLabel(placement, locale)), locale)}
        </Fact>
        <Fact label={t('regex_affects')}>{regexEffectLabel(regex, locale)}</Fact>
        <Fact label={t('depth_range')}>{formatDepthRange(regex, locale)}</Fact>
        <Fact label={entryFieldLabel('/runOnEdit', locale)}>{t(regex.runOnEdit ? 'runs_again' : 'does_not_run')}</Fact>
      </FactsPanel>
      <CodeViewer
        className={styles.code}
        name={entryFieldLabel('/findRegex', locale)}
        meta={groups.length === 0 ? undefined
          : groups.length === 1 ? t('capture_group') : t('capture_groups', { value1: String(groups.length) })}
        source={regex.findRegex}
      >
        {regex.findRegex.length > MARKED_PATTERN_LENGTH ? undefined : (
          <pre className={styles.pattern} dir="ltr"><code>
            {tokens.map(({ group, kind, text }, index) => (
              <span data-group={text === ')' ? undefined : group} data-token={kind} key={index}>{text}</span>
            ))}
          </code></pre>
        )}
      </CodeViewer>
      <Replacement groups={groups} source={regex.replaceString} />
    </>
  );
}

export function RegexEntryModal({ regex, ...frame }: PreviewFrameProps & Readonly<{ regex: RegexEntryV1 }>) {
  return (
    <EntryModalFrame
      {...frame}
      kind="regex"
      size="code"
      title={regex.scriptName}
      badges={<DefaultSwitchBadge on={!regex.disabled} />}
    >
      <RegexEntryBody regex={regex} />
    </EntryModalFrame>
  );
}
