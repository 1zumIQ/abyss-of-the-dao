'use client';
import { translate, type Locale } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { codePointLength } from '@daoyuan/schema/text';
import {
  OPENING_PROFICIENCY_MAX,
  OPENING_PROFICIENCY_MIN,
  openingPresetContentSchema,
  type CompanionFields,
  type Mode,
  type OpeningPresetContent,
} from '@daoyuan/domain/opening/contracts';
import { directorySourceSchema, getOpeningDirectoryPreset, type DirectorySource } from '@daoyuan/domain/opening/directory';
import { buildOpeningDirectory } from '@daoyuan/domain/opening/directory-projection';
import { openingSchemaIssueCode, type OpeningIssueCode } from '@daoyuan/domain/opening/issues';
import { createOpeningDraft } from '@daoyuan/domain/opening/draft';
import { applyOpeningPreset, openingModeRules } from '@daoyuan/rules/opening';
import { getCompanionFields, openingModeLabel, openingValueLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';
import { Badge } from '@daoyuan/ui/badge';
import { HelpHint } from '@daoyuan/ui/help-hint';
import { reportWorkshopClientFailure } from '@daoyuan/workshop-observability/browser-reporter';
import { useEffect, useMemo, type ReactNode } from 'react';

import { messages } from './messages';
import { initialOf } from './opening-ui';

const PREVIEW_ISSUE_MESSAGE_KEYS: Partial<Record<OpeningIssueCode, keyof typeof messages.en>> = {
  spiritRootRollRequired: 'openingpresetpreview.spiritRootRollRequired',
  realmUnavailable: 'openingpresetpreview.realmUnavailable',
  manualFortunesUnavailable: 'openingpresetpreview.customFortunesUnavailable',
  addingCompanionsUnavailable: 'openingpresetpreview.addingCompanionsUnavailable',
  editingCompanionsUnavailable: 'openingpresetpreview.editingCompanionsUnavailable',
  companionSelectionRequired: 'openingpresetpreview.selectedCompanionRequired',
  malformedText: 'openingpresetpreview.reenterText',
  unsafeName: 'openingpresetpreview.chooseAnotherName',
  duplicateTechniqueName: 'openingpresetpreview.uniqueTechniqueNames',
  duplicateFortuneName: 'openingpresetpreview.uniqueFortuneNames',
  duplicateCompanionName: 'openingpresetpreview.uniqueCompanionNames',
  fixedOpeningFormat: 'openingpresetpreview.plainTextOpening',
  emptyPartialPreset: 'openingpresetpreview.selectContent',
  presetTooLarge: 'openingpresetpreview.presetTooLarge',
  contentTooLong: 'openingpresetpreview.contentExceedsALengthOrQuantityLimit',
  invalidContent: 'openingpresetpreview.checkTheContentFormat',
};

/** Workshop shows author-facing copy for the codes it can reach; other codes use the fallback. */
function previewIssueMessage(code: OpeningIssueCode, locale: Locale, fallback: keyof typeof messages.en): string {
  return translate(messages, locale, PREVIEW_ISSUE_MESSAGE_KEYS[code] ?? fallback);
}

function validationFieldLabel(field: PropertyKey | undefined, locale: Locale): string | undefined {
  if (typeof field !== 'string') return undefined;
  const labels: Readonly<Record<string, keyof typeof messages.en>> = {
    displayName: 'presetName',
    values: 'openingpresetpreview.presetContent',
    protagonist: 'characterDetails',
    companion: 'partialCurrentCompanionDetails',
    companions: 'travellingCompanions',
    techniques: 'field.techniques',
    fortunes: 'field.fortunes',
    opening: 'scenarioAndOpening',
    text: 'openingpresetform.openingContent',
    scene: 'openingpresetform.scenarioDescription',
    mode: 'playerMode',
    kind: 'openingMethod',
    scope: 'openingpresetpreview.presetType',
  };
  if (Object.hasOwn(labels, field)) return translate(messages, locale, labels[field]!);
  const label = openingValueLabel(field, locale);
  return label === field ? translate(messages, locale, 'openingpresetpreview.presetContent') : label;
}

function skippedFieldLabel(field: string, locale: Locale): string {
  const keys: Readonly<Record<string, keyof typeof messages.en>> = {
    protagonist: 'field.protagonist',
    companion: 'field.companion',
    opening: 'field.opening',
    companions: 'field.companions',
    'protagonist.fortunes': 'field.fortunes',
    'protagonist.techniques': 'field.techniques',
  };
  if (Object.hasOwn(keys, field)) return translate(messages, locale, keys[field]!);
  const [target, key = ''] = field.split('.');
  return `${translate(messages, locale, target === 'protagonist' ? 'field.character' : 'field.daoCompanion')} · ${openingValueLabel(key, locale)}`;
}

const FACT_FIELDS = ['gender', 'race', 'realm', 'spiritRoot', 'identity'] as const;

function Section({ title, count, children }: Readonly<{ title: string; count?: string; children: ReactNode }>) {
  return (
    <section className="c-opening-got__sec" aria-label={title}>
      <h5 className="c-opening-got__h"><span>{title}</span><small>{count}</small></h5>
      {children}
    </section>
  );
}

function Facts({ facts }: Readonly<{ facts: readonly { key: string; label: string; value: string; open: boolean }[] }>) {
  return (
    <dl className="c-opening-got__facts">
      {facts.map((fact) => (
        <div key={fact.key} className={fact.open ? 'c-opening-got__fact is-open' : 'c-opening-got__fact'}>
          <dt>{fact.label}</dt>
          <dd>{fact.value}</dd>
        </div>
      ))}
    </dl>
  );
}

/** "What the player gets": the loaded result of the preset, one block per section, as the new-game screen applies it. */
export function OpeningPresetPreview({ entryId, value, source, mode }: Readonly<{
  entryId: string;
  value: OpeningPresetContent;
  source: DirectorySource;
  /** The preset's own mode, or for a partial combination the mode it is previewed in. */
  mode: Mode;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const preview = useMemo(() => {
    const parsed = openingPresetContentSchema.safeParse(value);
    if (!parsed.success) return { kind: 'invalid' as const, issues: parsed.error.issues };
    if (!directorySourceSchema.safeParse(source).success) return { kind: 'unavailable' as const };
    try {
      const directory = buildOpeningDirectory([{ ...source, openingPresets: { [entryId]: parsed.data }, openingPresetOrder: [entryId] }]);
      const preset = getOpeningDirectoryPreset(directory, 0);
      return { kind: 'ready' as const, result: applyOpeningPreset(createOpeningDraft(mode), preset) };
    } catch (error) {
      // Valid input that cannot be applied is a bug. The author keeps editing, so it is reported below.
      return { kind: 'failed' as const, error };
    }
  }, [entryId, mode, source, value]);
  const bug = preview.kind === 'failed' ? preview.error : undefined;
  useEffect(() => {
    if (bug !== undefined) reportWorkshopClientFailure(bug, { subsystem: 'authoring', operation: 'preview_opening_preset' });
  }, [bug]);

  const modeLabel = openingModeLabel(mode, locale);
  const rules = openingModeRules(mode);
  const partial = value.scope === 'partial';
  const authored = value.values.protagonist ?? {};

  function body(): ReactNode {
    if (preview.kind === 'invalid') {
      return (
        <div role="status" className="c-opening-got__issues">
          <h5 className="c-opening-got__h"><span>{translateCopy('fixTheFollowingContent')}</span></h5>
          <ul className="c-opening-notes">{preview.issues.map((issue, index) => {
            const label = validationFieldLabel(issue.path.at(-1), locale);
            const message = issue.code === 'too_small' ? translateCopy('openingpresetpreview.enterANonEmptyNameOrAtLeastOne')
              : previewIssueMessage(openingSchemaIssueCode(issue), locale, 'openingpresetpreview.checkTheContentFormat');
            return <li key={index}>{label ? translateCopy('openingpresetpreview.fieldIssue', { value1: label, value2: message }) : message}</li>;
          })}</ul>
        </div>
      );
    }
    if (preview.kind === 'failed') return <p role="status" className="c-opening-got__none">{translateCopy('openingpresetpreview.previewFailed')}</p>;
    if (preview.kind === 'unavailable') return <p role="status" className="c-opening-got__none">{translateCopy('completeTheWorkNameAndVersionBeforeViewingThe')}</p>;
    const { draft, skipped } = preview.result;
    const skippedFields = new Set(skipped.map((issue) => issue.field));
    const protagonist = draft.protagonist;
    const shows = (field: keyof typeof authored) => !partial || authored[field] !== undefined;
    const facts = FACT_FIELDS.filter(shows).map((key) => {
      const rolled = key === 'spiritRoot' && (skippedFields.has('protagonist.spiritRoot') || (!partial && rules.spiritRootRolls > 0));
      const text = authored[key] !== undefined && !skippedFields.has(`protagonist.${key}`) ? protagonist[key] : '';
      return {
        key,
        label: openingValueLabel(key, locale),
        value: rolled ? translateCopy('got.rolled') : text || translateCopy('got.playerChooses'),
        open: rolled || !text,
      };
    });
    const showCharacter = !partial || [...FACT_FIELDS, 'name' as const].some((key) => authored[key] !== undefined);
    const name = shows('name') ? protagonist.name : '';
    const fortunesDrawn = !rules.manualFortunes;
    const currentCompanion: CompanionFields = value.scope === 'partial' ? value.values.companion ?? {} : {};
    const companionFacts = getCompanionFields(locale).filter(({ key }) => currentCompanion[key] !== undefined).map(({ key, label }) => ({
      key, label, value: currentCompanion[key] || translateCopy('got.playerChooses'), open: !currentCompanion[key],
    }));
    const notices = [
      ...skipped.map((issue) => translateCopy('openingpresetpreview.fieldIssue', {
        value1: skippedFieldLabel(issue.field, locale),
        value2: previewIssueMessage(issue.code, locale, 'openingpresetpreview.settingSkipped'),
      })),
      ...(!partial && rules.spiritRootRolls > 0 && !rules.manualFortunes ? [translateCopy('thePlayerMustStillDrawSpiritualRootsAndFortunes')] : []),
    ];
    return (
      <>
        {showCharacter ? (
          <Section title={translateCopy('characterDetails')}>
            <div className="c-opening-got__who">
              <span className="c-opening-avatar">{name ? initialOf(name) : '?'}</span>
              <b className={name ? 'c-opening-got__name' : 'c-opening-got__name is-open'}>{name || translateCopy('got.playerNames')}</b>
            </div>
            {facts.length > 0 ? <Facts facts={facts} /> : null}
          </Section>
        ) : null}
        {!partial || authored.techniques !== undefined ? (
          <Section title={translateCopy('techniques')} count={String(protagonist.techniques.length)}>
            {protagonist.techniques.length > 0 ? (
              <ul className="c-opening-got__techs">{protagonist.techniques.map((technique) => {
                const proficiency = technique.proficiency ?? 0;
                return (
                  <li key={technique.name}>
                    <span className="c-opening-got__tech-name"><b>{technique.name || translateCopy('got.unnamed')}</b><small>{[technique.type, technique.realm].filter(Boolean).join(' · ')}</small></span>
                    <span className="c-opening-got__meter" role="meter" aria-valuemin={OPENING_PROFICIENCY_MIN} aria-valuemax={OPENING_PROFICIENCY_MAX} aria-valuenow={proficiency} aria-label={translateCopy('got.proficiency', { value1: technique.name })}><i style={{ width: `${proficiency}%` }} /></span>
                    <span className="c-opening-got__num">{proficiency}</span>
                  </li>
                );
              })}</ul>
            ) : <p className="c-opening-got__none">{translateCopy('got.none')}</p>}
          </Section>
        ) : null}
        {!partial || authored.fortunes !== undefined ? (
          <Section title={translateCopy('fortunes')} count={fortunesDrawn ? '' : String(protagonist.fortunes.length)}>
            {fortunesDrawn ? <p className="c-opening-got__none">{translateCopy('got.fortunesDrawn', { value1: modeLabel })}</p>
              : protagonist.fortunes.length > 0 ? <ul className="c-opening-got__chips">{protagonist.fortunes.map((fortune) => <li key={fortune.name}>{fortune.name || translateCopy('got.unnamed')}</li>)}</ul>
                : <p className="c-opening-got__none">{translateCopy('got.none')}</p>}
          </Section>
        ) : null}
        {!partial || value.values.companions !== undefined ? (
          <Section title={translateCopy('got.companions')} count={String(draft.companions.length)}>
            {draft.companions.length > 0 ? (
              <ul className="c-opening-got__comps">{draft.companions.map((companion) => (
                <li key={companion.name}>
                  <span className="c-opening-avatar">{initialOf(companion.name)}</span>
                  <span><b>{companion.name}</b><small>{[companion.realm, companion.race].filter(Boolean).join(' · ')}</small></span>
                </li>
              ))}</ul>
            ) : <p className="c-opening-got__none">{translateCopy('got.none')}</p>}
          </Section>
        ) : null}
        {companionFacts.length > 0 ? (
          <Section title={translateCopy('partialCurrentCompanionDetails')}>
            <Facts facts={companionFacts} />
          </Section>
        ) : null}
        {!partial || value.values.opening !== undefined ? (
          <Section title={translateCopy('got.opening')}>
            <p className="c-opening-got__opening">
              <b>{draft.opening.kind === 'fixed' ? translateCopy('got.fixed') : translateCopy('got.generated')}</b>
              <small>{draft.opening.kind === 'fixed'
                ? translateCopy('got.fixedSub', { value1: codePointLength(draft.opening.text).toLocaleString(locale) })
                : translateCopy('got.generatedSub')}</small>
            </p>
          </Section>
        ) : null}
        {notices.length > 0 ? <ul className="c-opening-notes" aria-label={translateCopy('openingpresetpreview.openingPresetPreview')}>{notices.map((notice) => <li key={notice}>{notice}</li>)}</ul> : null}
      </>
    );
  }

  return (
    <OpeningPresetPreviewCard>
      <section className="c-opening-got" aria-label={translateCopy('openingpresetpreview.loadedResult')}>
        <div className="c-opening-got__badges">
          <Badge variant="outline">{partial ? translateCopy('got.partial') : translateCopy('got.complete')}</Badge>
          <Badge variant="secondary">{translateCopy('got.mode', { value1: modeLabel })}</Badge>
        </div>
        {body()}
      </section>
    </OpeningPresetPreviewCard>
  );
}

/** The aside card; without a preset it shows only its title. */
export function OpeningPresetPreviewCard({ children }: Readonly<{ children?: ReactNode }>) {
  const translateCopy = useTranslations(messages);
  return (
    <section className="c-opening-card c-panel" aria-labelledby="opening-preview-title">
      <div className="c-opening-sec__head">
        <h4 id="opening-preview-title">{translateCopy('preview')}</h4>
        <HelpHint label={translateCopy('preview')} size="compact">{translateCopy('viewTheEffectOfLoadingThePresetAndThe')}</HelpHint>
      </div>
      {children}
    </section>
  );
}
