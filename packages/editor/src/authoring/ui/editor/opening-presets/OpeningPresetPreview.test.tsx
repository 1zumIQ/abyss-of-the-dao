/** @vitest-environment jsdom */

import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { OpeningPresetContent } from '@daoyuan/domain/opening/contracts';
import { openingValueLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';

import { messages } from './messages';
import { OpeningPresetPreview } from './OpeningPresetPreview';

type MessageKey = keyof typeof messages.en;

const entryId = 'entry_019f7920-0000-7000-8000-000000000002';
const source = { packageId: 'mod:pub_v1_00000000000000000000000000000000.openings', version: '1.0.0', displayName: '仙缘合集' };

const partialPreset: OpeningPresetContent = { displayName: '修行组合', scope: 'partial', values: {
  protagonist: {
    race: '狐族',
    appearance: '',
    spiritRoot: '火灵根',
    fortunes: [{ name: '天生剑骨', description: '剑道修行顺遂' }],
    techniques: [{ name: '归元诀', description: '凝气归元', proficiency: 0 }],
  },
  companions: [{ name: '阿离' }],
} };

afterEach(() => { act(() => setClientLocale('en')); });

function renderPreview(value: OpeningPresetContent, locale: Locale = 'en') {
  act(() => setClientLocale(locale));
  render(<LocaleProvider><OpeningPresetPreview entryId={entryId} source={source} value={value} /></LocaleProvider>);
  const message = (key: MessageKey, parameters?: MessageParameters) => translate(messages, locale, key, parameters);
  const region = (key: MessageKey) => screen.getByRole('region', { name: message(key) });
  /** The per-step choice for a character or companion field, as the preview names it. */
  const fieldChoice = (target: 'character' | 'daoCompanion', key: string) => (
    `${message(`field.${target}`)} · ${openingValueLabel(key, locale)}`
  );
  const choosePlayerMode = (mode: 'normal') => {
    fireEvent.change(screen.getByRole('combobox', { name: message('previewPlayerMode') }), { target: { value: mode } });
  };
  return { message, region, fieldChoice, choosePlayerMode };
}

/** Opens a per-step choice by its summary and returns its contents. */
function openChoice(choices: HTMLElement, name: string) {
  fireEvent.click(within(choices).getByText(name));
  return within(choices).getByRole('group', { name });
}

describe('OpeningPresetPreview', () => {
  it('previews the loaded result of a partial preset in simple mode', () => {
    const { region } = renderPreview(partialPreset);

    expect(within(region('openingpresetpreview.loadedResult')).getByText('阿离')).toBeInTheDocument();
  });

  it('offers each authored field as a per-step choice and leaves empty fields out', () => {
    const { region, message, fieldChoice } = renderPreview(partialPreset);
    const choices = region('optionsAtEachStep');

    expect(within(choices).getByRole('group', { name: fieldChoice('character', 'race') })).toBeInTheDocument();
    expect(within(choices).queryByRole('group', { name: fieldChoice('character', 'appearance') })).not.toBeInTheDocument();
    const technique = openChoice(choices, `${message('field.techniques')} 1`);
    expect(within(technique).getByText('归元诀')).toBeInTheDocument();
    expect(within(technique).getByText('0')).toBeInTheDocument();
  });

  it.each(['en', 'zh'] as const)('explains in %s what the selected player mode skips', (locale) => {
    const { region, message, fieldChoice, choosePlayerMode } = renderPreview(partialPreset, locale);
    choosePlayerMode('normal');

    const skipped = region('openingpresetpreview.itemsSkippedByMode');
    expect(within(skipped).getByText(message('openingpresetpreview.fieldIssue', {
      value1: fieldChoice('character', 'spiritRoot'),
      value2: message('openingpresetpreview.spiritRootRollRequired'),
    }))).toBeInTheDocument();
    expect(skipped).toHaveTextContent(message('openingpresetpreview.customFortunesUnavailable'));
    expect(skipped).toHaveTextContent(message('openingpresetpreview.addingCompanionsUnavailable'));
  });

  it('keeps restricted choices selectable while the player mode skips them on load', () => {
    const { region, message, fieldChoice, choosePlayerMode } = renderPreview(partialPreset);
    choosePlayerMode('normal');

    const choices = region('optionsAtEachStep');
    expect(openChoice(choices, fieldChoice('character', 'spiritRoot'))).toHaveTextContent('火灵根');
    expect(within(choices).getByRole('group', { name: `${message('field.fortunes')} 1` })).toBeInTheDocument();
    expect(within(region('openingpresetpreview.loadedResult')).queryByText('阿离')).not.toBeInTheDocument();
  });

  it('previews companion-only partial data without inventing a name and explains the missing target', () => {
    const { region, message, fieldChoice } = renderPreview(
      { displayName: '道侣衣着', scope: 'partial', values: { companion: { clothing: '月白长衫' } } },
    );

    expect(region('openingpresetpreview.itemsSkippedByMode'))
      .toHaveTextContent(message('openingpresetpreview.selectedCompanionRequired'));
    const choices = region('optionsAtEachStep');
    expect(openChoice(choices, fieldChoice('daoCompanion', 'clothing'))).toHaveTextContent('月白长衫');
    expect(within(choices).queryByRole('group', { name: fieldChoice('daoCompanion', 'name') })).not.toBeInTheDocument();
  });

  const validationCases = ([
    {
      name: 'duplicate techniques', field: 'field.techniques', issue: 'openingpresetpreview.uniqueTechniqueNames',
      value: { displayName: '重复功法', scope: 'partial', values: { protagonist: { techniques: [{ name: '归元诀', description: '第一份' }, { name: '归元诀', description: '第二份' }] } } },
    },
    {
      name: 'unrecognized custom refinement', field: 'presetName', issue: 'openingpresetpreview.checkTheContentFormat',
      value: { displayName: ' 首尾空格 ', scope: 'partial', values: { protagonist: { name: '林青' } } },
    },
  ] satisfies Array<{ name: string; field: MessageKey; issue: MessageKey; value: OpeningPresetContent }>)
    .flatMap((testCase) => (['en', 'zh'] as const).map((locale) => ({ ...testCase, locale })));

  it.each(validationCases)('reports $name validation in $locale instead of a preview', ({ value, field, issue, locale }) => {
    const { message } = renderPreview(value, locale);

    expect(screen.getByRole('status')).toHaveTextContent(message('openingpresetpreview.fieldIssue', {
      value1: message(field),
      value2: message(issue),
    }));
    expect(screen.queryByRole('region', { name: message('optionsAtEachStep') })).not.toBeInTheDocument();
  });
});
