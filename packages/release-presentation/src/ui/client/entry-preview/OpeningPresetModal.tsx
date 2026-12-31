'use client';

import type { OpeningPresetContent } from '@daoyuan/domain/opening/contracts';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import {
  getCompanionFields,
  getProtagonistFields,
  openingModeLabel,
  type OpeningTextFieldDefinition,
} from '@daoyuan/release-presentation/domain/opening-preset-fields';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';

import { EntryModalFrame, type PreviewFrameProps } from './EntryModalFrame';
import { EntryBadge, Fact, FactsPanel, Section } from './entry-parts';
import styles from './entry-preview.module.css';

const COLUMNS = 4;

/** Author text of a preset. It enters the game as it stands, so every character and line of it shows. */
function PresetText({ children }: Readonly<{ children: string }>) {
  return <p className={styles.text}>{children}</p>;
}

/** How much of a row a field takes: a paragraph the rest of it, or all of it, by what authors write there. */
function fieldSpan({ key, paragraph }: OpeningTextFieldDefinition<string>): number | undefined {
  if (!paragraph || key === 'spiritRoot') return undefined;
  return key === 'identity' ? COLUMNS - 1 : COLUMNS;
}

function Profile<Key extends string>({ fields, values }: Readonly<{
  fields: readonly OpeningTextFieldDefinition<Key>[];
  values: Readonly<Partial<Record<Key, string>>>;
}>) {
  const filled = fields.filter(({ key }) => values[key]);
  if (filled.length === 0) return null;
  return (
    <FactsPanel columns={COLUMNS}>
      {filled.map((field) => (
        <Fact key={field.key} label={field.label} span={fieldSpan(field)} wide={field.paragraph}>
          {field.paragraph ? <PresetText>{values[field.key]!}</PresetText> : values[field.key]}
        </Fact>
      ))}
    </FactsPanel>
  );
}

function Item({ name, facts = [], description }: Readonly<{
  name: string;
  facts?: readonly (string | undefined)[];
  description: string;
}>) {
  const meta = facts.filter(Boolean).join(' · ');
  return (
    <article className={styles.item}>
      <div className={styles.itemHead}><h4>{name}</h4>{meta ? <span>{meta}</span> : null}</div>
      {description.trim() === '' ? null : <PresetText>{description}</PresetText>}
    </article>
  );
}

function PresetSections({ preset }: Readonly<{ preset: OpeningPresetContent }>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  const { protagonist, companions = [], opening } = preset.values;
  const companion = preset.scope === 'partial' ? preset.values.companion : undefined;
  const { techniques = [], fortunes = [], ...profile } = protagonist ?? {};
  const companionFields = getCompanionFields(locale);
  const openingText = opening?.kind === 'fixed' ? opening.text : opening?.scene;
  return (
    <>
      {Object.values(profile).some(Boolean) ? (
        <Section title={t('character_profile')}><Profile fields={getProtagonistFields(locale)} values={profile} /></Section>
      ) : null}
      {techniques.length === 0 ? null : (
        <Section title={t('cultivation_techniques')}>
          {techniques.map(({ name, description, proficiency, realm, type }) => (
            <Item
              key={name}
              name={name}
              facts={[type, realm, proficiency === undefined ? undefined : t('proficiency_value', { value1: String(proficiency) })]}
              description={description}
            />
          ))}
        </Section>
      )}
      {fortunes.length === 0 ? null : (
        <Section title={t('fortune')}>{fortunes.map((fortune) => <Item key={fortune.name} {...fortune} />)}</Section>
      )}
      {companion && Object.values(companion).some(Boolean) ? (
        <Section title={t('current_companion_profile')}><Profile fields={companionFields} values={companion} /></Section>
      ) : null}
      {companions.length === 0 ? null : (
        <Section title={t('traveling_companions')}>
          {companions.map((values) => <Profile fields={companionFields} key={values.name} values={values} />)}
        </Section>
      )}
      {opening ? (
        <Section title={t(opening.kind === 'fixed' ? 'fixed_opening' : 'opening_scenario')}>
          <PresetText>{openingText?.trim() ? openingText : t('generate_an_opening_from_character_settings')}</PresetText>
        </Section>
      ) : null}
    </>
  );
}

/** What an opening preset fills in, in the order a player meets it. */
export function OpeningPresetModal({ preset, ...frame }: PreviewFrameProps & Readonly<{ preset: OpeningPresetContent }>) {
  const t = useTranslations(releasePresentationMessages);
  const { locale } = useLocale();
  return (
    <EntryModalFrame
      {...frame}
      kind="openingPreset"
      title={preset.displayName}
      badges={(
        <EntryBadge>
          {preset.scope === 'complete'
            ? t('full_opening_value_mode', { value1: openingModeLabel(preset.values.mode, locale) })
            : t('partial_combination')}
        </EntryBadge>
      )}
    >
      <PresetSections preset={preset} />
    </EntryModalFrame>
  );
}
