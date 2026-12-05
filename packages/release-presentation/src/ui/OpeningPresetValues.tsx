'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import type { OpeningPresetContent } from '@daoyuan/domain/opening/contracts';
import { openingValueLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';

import './opening-preset-values.css';

export function OpeningValuePreview({ value }: Readonly<{ value: unknown }>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  if (typeof value === 'string' || typeof value === 'number') return <p className="c-opening-values__text">{value}</p>;
  if (!value || typeof value !== 'object') return null;
  if ('kind' in value) {
    const text = value.kind === 'fixed' && 'text' in value ? value.text : 'scene' in value ? value.scene : '';
    return <p className="c-opening-values__text">{typeof text === 'string' && text ? text : t("generate_an_opening_from_character_settings")}</p>;
  }
  return (
    <dl className="c-opening-values__fields">
      {Object.entries(value).flatMap(([key, text]) => {
        const label = openingValueLabel(key, locale);
        if (!label || (typeof text !== 'string' && typeof text !== 'number') || text === '') return [];
        return [<div key={key}><dt>{label}</dt><dd>{text}</dd></div>];
      })}
    </dl>
  );
}

/** Read-only preset body shared with the authoring preview's field renderer. */
export function OpeningPresetDetails({ preset }: Readonly<{ preset: OpeningPresetContent }>) {
  const t = useTranslations(releasePresentationMessages);
  const { protagonist, companions, opening } = preset.values;
  const companion = preset.scope === 'partial' ? preset.values.companion : undefined;
  return (
    <div className="c-opening-values">
      {protagonist ? <section><h2>{t("character_profile")}</h2><OpeningValuePreview value={protagonist} /></section> : null}
      {protagonist?.techniques?.length ? (
        <section><h2>{t("cultivation_techniques")}</h2>{protagonist.techniques.map(({ name, ...values }) => (
          <section key={name}><h3>{name}</h3><OpeningValuePreview value={values} /></section>
        ))}</section>
      ) : null}
      {protagonist?.fortunes?.length ? (
        <section><h2>{t("fortune")}</h2>{protagonist.fortunes.map(({ name, description }) => (
          <section key={name}><h3>{name}</h3><OpeningValuePreview value={description} /></section>
        ))}</section>
      ) : null}
      {companion ? <section><h2>{t("current_companion_profile")}</h2><OpeningValuePreview value={companion} /></section> : null}
      {companions?.length ? (
        <section><h2>{t("traveling_companions")}</h2>{companions.map(({ name, ...values }) => (
          <section key={name}><h3>{name}</h3><OpeningValuePreview value={values} /></section>
        ))}</section>
      ) : null}
      {opening ? <section><h2>{opening.kind === 'fixed' ? t("fixed_opening") : t("opening_scenario")}</h2><OpeningValuePreview value={opening} /></section> : null}
    </div>
  );
}
