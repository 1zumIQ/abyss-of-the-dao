/** @vitest-environment jsdom */

import { act, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { setClientLocale } from '@daoyuan/i18n/browser';
import { translate, type Locale, type MessageParameters } from '@daoyuan/i18n/core';
import { LocaleProvider } from '@daoyuan/i18n/react';
import type { Mode, OpeningPresetContent } from '@daoyuan/domain/opening/contracts';
import { openingModeLabel, openingValueLabel } from '@daoyuan/release-presentation/domain/opening-preset-fields';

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
    techniques: [{ name: '归元诀', type: '心法', realm: '练气', description: '凝气归元', proficiency: 35 }],
  },
  companions: [{ name: '阿离', realm: '练气', race: '狐族' }],
} };

afterEach(() => { act(() => setClientLocale('en')); });

function renderPreview(value: OpeningPresetContent, { locale = 'en', mode = 'simple' }: { locale?: Locale; mode?: Mode } = {}) {
  act(() => setClientLocale(locale));
  render(<LocaleProvider><OpeningPresetPreview entryId={entryId} source={source} value={value} mode={value.scope === 'complete' ? value.values.mode : mode} /></LocaleProvider>);
  const message = (key: MessageKey, parameters?: MessageParameters) => translate(messages, locale, key, parameters);
  const result = () => screen.getByRole('region', { name: message('openingpresetpreview.loadedResult') });
  const block = (key: MessageKey) => within(result()).getByRole('region', { name: message(key) });
  return { message, result, block };
}

describe('OpeningPresetPreview', () => {
  it('shows what a partial combination gives a blank simple-mode draft, one block per shared section', () => {
    const { block, message } = renderPreview(partialPreset);

    expect(within(block('characterDetails')).getByText('狐族')).toBeInTheDocument();
    expect(within(block('characterDetails')).getByText('火灵根')).toBeInTheDocument();
    expect(within(block('characterDetails')).getByText(message('got.playerNames'))).toBeInTheDocument();
    expect(within(block('techniques')).getByText('心法 · 练气')).toBeInTheDocument();
    expect(within(block('techniques')).getByRole('meter', { name: message('got.proficiency', { value1: '归元诀' }) })).toHaveAttribute('aria-valuenow', '35');
    expect(within(block('fortunes')).getByText('天生剑骨')).toBeInTheDocument();
    expect(within(block('got.companions')).getByText('阿离')).toBeInTheDocument();
    expect(within(block('got.companions')).getByText('练气 · 狐族')).toBeInTheDocument();
    expect(within(screen.getByRole('region', { name: message('openingpresetpreview.loadedResult') })).queryByRole('region', { name: message('got.opening') })).not.toBeInTheDocument();
  });

  it.each(['en', 'zh'] as const)('explains in %s what the previewed player mode skips', (locale) => {
    const { block, message, result } = renderPreview(partialPreset, { locale, mode: 'normal' });

    expect(within(block('characterDetails')).getByText(message('got.rolled'))).toBeInTheDocument();
    expect(within(block('fortunes')).getByText(message('got.fortunesDrawn', { value1: openingModeLabel('normal', locale) }))).toBeInTheDocument();
    expect(within(block('got.companions')).getByText(message('got.none'))).toBeInTheDocument();
    const notices = within(result()).getByRole('list', { name: message('openingpresetpreview.openingPresetPreview') });
    expect(notices).toHaveTextContent(message('openingpresetpreview.fieldIssue', {
      value1: `${message('field.character')} · ${openingValueLabel('spiritRoot', locale)}`,
      value2: message('openingpresetpreview.spiritRootRollRequired'),
    }));
    expect(notices).toHaveTextContent(message('openingpresetpreview.customFortunesUnavailable'));
    expect(notices).toHaveTextContent(message('openingpresetpreview.addingCompanionsUnavailable'));
  });

  it('shows a complete opening in its own mode with the values left to the player', () => {
    const { block, message, result } = renderPreview({ displayName: '外门弟子', scope: 'complete', values: {
      mode: 'hard', protagonist: { name: '陆青川', gender: '男' }, opening: { kind: 'fixed', text: '山门前。' },
    } });

    expect(within(result()).getByText(message('got.mode', { value1: openingModeLabel('hard', 'en') }))).toBeInTheDocument();
    expect(within(block('characterDetails')).getByText('陆青川')).toBeInTheDocument();
    expect(within(block('characterDetails')).getAllByText(message('got.playerChooses'))).toHaveLength(3);
    expect(within(block('characterDetails')).getByText(message('got.rolled'))).toBeInTheDocument();
    expect(within(block('got.opening')).getByText(message('got.fixedSub', { value1: '4' }))).toBeInTheDocument();
    expect(within(result()).getByText(message('thePlayerMustStillDrawSpiritualRootsAndFortunes'))).toBeInTheDocument();
  });

  it('previews companion-only partial data and explains the missing target', () => {
    const { block, message, result } = renderPreview(
      { displayName: '道侣衣着', scope: 'partial', values: { companion: { clothing: '月白长衫' } } },
    );

    expect(within(block('partialCurrentCompanionDetails')).getByText('月白长衫')).toBeInTheDocument();
    expect(within(result()).getByRole('list', { name: message('openingpresetpreview.openingPresetPreview') }))
      .toHaveTextContent(message('openingpresetpreview.selectedCompanionRequired'));
    expect(within(result()).queryByRole('region', { name: message('characterDetails') })).not.toBeInTheDocument();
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
    const { message, result } = renderPreview(value, { locale });

    expect(screen.getByRole('status')).toHaveTextContent(message('openingpresetpreview.fieldIssue', {
      value1: message(field),
      value2: message(issue),
    }));
    expect(within(result()).queryByRole('region', { name: message('techniques') })).not.toBeInTheDocument();
  });
});
