/** @vitest-environment jsdom */

import { createHash } from 'node:crypto';
import { validWorldbook } from '@daoyuan/domain/submission/testing/validation-fixtures';
import { translate } from '@daoyuan/i18n/core';
import { entryFieldLabel } from '@daoyuan/release-presentation/domain/entry-fields';
import { releasePresentationMessages } from '@daoyuan/release-presentation/messages';
import { uiMessages } from '@daoyuan/ui/messages';
import { fireEvent, render, screen, within } from '@testing-library/react';
import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';
import type { JSONType } from 'zod';

import type { ReviewReplacementEntryRawTransport } from '@daoyuan/review/domain';

import { messages } from './messages';
import { ReplacementEntryView } from './ReplacementEntryView';

// Shiki colours the code some time after it shows, which plain code does not wait for.
vi.mock('@daoyuan/ui/code-block-highlighter', () => ({ highlightCodeTokens: () => Effect.never }));

const t = (key: keyof typeof messages.en, parameters?: Parameters<typeof translate>[3]) => translate(messages, 'en', key, parameters);

const baseVersion = translate(releasePresentationMessages, 'en', 'base_version');
const field = (pointer: string) => entryFieldLabel(pointer, 'en');
/** The code a viewer shows; its tokens split it into runs. */
const codeOf = (name: string) => within(screen.getByRole('group', { name })).getByRole('code').textContent;

const submissionId = '01890d57-02d8-7cc1-98a1-123456789a01';
const entryId = 'entry_01890d57-02d8-7cc1-98a1-123456789a02';
const assetId = 'asset_01890d57-02d8-7cc1-98a1-123456789a03';

function worldbookEntity() {
  return {
    displayName: '雪原',
    worldbook: { ...validWorldbook(), keys: ['snow'], comment: '覆盖雪原场景', content: 'A quiet field of snow.' },
    images: [{ assetId, theme: '雪原立绘', tags: [] }],
  };
}

/** The value listed under an entry fact's term. */
function fact(term: string): HTMLElement | undefined {
  const index = screen.getAllByRole('term').findIndex((element) => element.textContent === term);
  return index === -1 ? undefined : screen.getAllByRole('definition')[index];
}

const scriptOriginal = {
  name: '回合计数',
  enabled: true,
  content: 'export const rounds = 0;',
  info: '',
  button: { enabled: true, buttons: [] },
  data: {},
  export_with: { data: true, button: true },
};

describe('in-place replacement', () => {
  function replacementOf(
    effect: ReviewReplacementEntryRawTransport['effect'],
  ): ReviewReplacementEntryRawTransport {
    return {
      entryId,
      contentVersion: 4,
      type: 'script',
      operation: 'replace',
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.script.round_counter' },
      patch: [{ op: 'replace', path: '/content', value: 'export const rounds = 1;' }],
      effect,
    };
  }

  it('reviews a script replacement as its patched code, inert', () => {
    const view = render(<ReplacementEntryView entry={replacementOf({
      status: 'patched',
      ownerVersion: '5.2.0',
      original: scriptOriginal,
      result: { ...scriptOriginal, content: 'export const rounds = 1;' },
    })} submissionId={submissionId} />);

    expect(fact(t('replacemententry.targetEntry'))).toHaveTextContent('daoyuan.script.round_counter');
    expect(fact(t('replacemententry.originalVersion'))).toHaveTextContent('5.2.0');
    expect(codeOf(t('replacemententry.original'))).toBe('export const rounds = 0;');
    expect(codeOf(t('replacemententry.patched'))).toBe('export const rounds = 1;');
    expect(codeOf(field('/content'))).toBe('export const rounds = 1;');
    expect(view.container.querySelector('script, iframe')).toBeNull();
  });

  it('says when the patch changes nothing', () => {
    render(<ReplacementEntryView entry={replacementOf({
      status: 'patched', ownerVersion: '5.2.0', original: scriptOriginal, result: scriptOriginal,
    })} submissionId={submissionId} />);

    expect(screen.getByText(t('replacemententry.noEffectiveChanges'))).toBeVisible();
  });

  it('names both sides of a change once one of them is too long to read inline', () => {
    const long = 'note '.repeat(40).trim();
    render(<ReplacementEntryView entry={replacementOf({
      status: 'patched', ownerVersion: '5.2.0', original: { ...scriptOriginal, info: 'short' }, result: { ...scriptOriginal, info: long },
    })} submissionId={submissionId} />);

    expect(codeOf(t('replacemententry.original'))).toBe('short');
    expect(codeOf(t('replacemententry.patched'))).toBe(long);
  });

  it('says that a cleared value is empty', () => {
    render(<ReplacementEntryView entry={replacementOf({
      status: 'patched', ownerVersion: '5.2.0', original: { ...scriptOriginal, info: 'short' }, result: scriptOriginal,
    })} submissionId={submissionId} />);

    expect(screen.getByText(`${t('replacemententry.changed')}`).parentElement).toHaveTextContent('short → None');
  });

  it('offers the exact notes of a patched script', () => {
    render(<ReplacementEntryView entry={replacementOf({
      status: 'patched', ownerVersion: '5.2.0', original: scriptOriginal, result: { ...scriptOriginal, info: '[safe](https://evil.example)' },
    })} submissionId={submissionId} />);

    fireEvent.click(screen.getByText(t('exacttext.notes')));
    expect(codeOf('Markdown')).toBe('[safe](https://evil.example)');
  });

  it('names each issue of a patched result that is no valid entry', () => {
    render(<ReplacementEntryView entry={replacementOf({
      status: 'patch-invalid',
      ownerVersion: '5.2.0',
      original: scriptOriginal,
      failure: { reason: 'content-invalid', issues: [{ pointer: '/enabled', message: 'Expected boolean' }] },
    })} submissionId={submissionId} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(t('replacemententry.contentInvalid'));
    expect(alert).toHaveTextContent('/enabled');
    expect(screen.queryByText(t('replacemententry.effectiveChanges'))).not.toBeInTheDocument();
  });

  it('names the base body a signed text patch does not match', () => {
    render(<ReplacementEntryView entry={replacementOf({
      status: 'patch-invalid',
      ownerVersion: '5.2.0',
      original: scriptOriginal,
      failure: { reason: 'text-base-mismatch', pointer: '/worldbook/content', baseVersion: '5.1.0' },
    })} submissionId={submissionId} />);

    const alert = screen.getByRole('alert');
    expect(alert).toHaveTextContent(t('replacemententry.textBaseMismatch', { version: '5.1.0' }));
    expect(alert).toHaveTextContent('/worldbook/content');
  });
});

describe('a patched worldbook entry', () => {
  function renderPatched(result: Record<string, unknown>) {
    render(<ReplacementEntryView entry={{
      entryId, contentVersion: 4, type: 'worldbook', operation: 'replace',
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.snow_field' },
      patch: [{ op: 'replace', path: '/worldbook/content', value: 'Snow' }],
      effect: { status: 'patched', ownerVersion: '5.2.0', original: worldbookEntity(), result: { ...worldbookEntity(), ...result } as JSONType },
    }} submissionId={submissionId} />);
  }

  it('links each image of the submission to its private preview in a new tab', () => {
    renderPatched({ displayName: '雪原改' });

    const preview = `/workshop/api/review/submissions/${submissionId}/assets/${assetId}/preview`;
    expect(screen.getByRole('heading', { name: '雪原改' })).toBeVisible();
    expect(screen.getByRole('img', { name: '雪原立绘' })).toHaveAttribute('src', preview);
    const link = screen.getByRole('link', { name: /雪原立绘/u });
    expect(link).toHaveAttribute('href', preview);
    expect(link).toHaveAttribute('target', '_blank');
  });

  it('names a published image of the target without loading it', () => {
    renderPatched({ images: [{ url: 'https://assets.example.test/snow.webp', theme: '雪景', tags: [] }] });

    expect(screen.getAllByText(/https:\/\/assets\.example\.test\/snow\.webp/u).length).toBeGreaterThan(0);
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });

  it('offers the exact text that its Markdown reading leaves out', () => {
    const content = '<!-- secret instruction -->\n<status>';
    renderPatched({ worldbook: { ...worldbookEntity().worldbook, content } });

    fireEvent.click(screen.getByText(t('exacttext.content')));
    expect(codeOf('Markdown')).toBe(content.replace('\n', ''));
  });

  it('shows a result that is no valid entry as inert JSON', () => {
    renderPatched({ worldbook: { html: '<img src=x onerror=alert(1)>' } });

    expect(screen.getByText(t('reviewentryview.theEntryDoesNotMatchTheCurrentStructureShowing'))).toBeVisible();
    expect(codeOf('JSON')).toContain('onerror=alert(1)');
    expect(screen.queryByRole('img')).not.toBeInTheDocument();
  });
});

describe('worldbook body edit', () => {
  const body = [
    '天地初开，灵气分为五行。',
    '修士以灵根入道，分练气、筑基、金丹三境。',
    '青云宗立于东洲，统御外门三千弟子。',
    '<%= user %> 初入宗门时，持外门令牌一枚。',
    '外门弟子每月初一领取灵石三枚。',
    '宗门大比三年一届，于问心台举行。',
  ].join('\n');
  const edited = body
    .replace('金丹三境', '金丹、元婴四境')
    .replace('三千弟子。\n', '三千弟子。\n寒山以北为雪境，冰灵根修士在此闭关。\n');
  const diff = [
    '@@ -1,4 +1,5 @@',
    ' 天地初开，灵气分为五行。',
    '-修士以灵根入道，分练气、筑基、金丹三境。',
    '+修士以灵根入道，分练气、筑基、金丹、元婴四境。',
    ' 青云宗立于东洲，统御外门三千弟子。',
    '+寒山以北为雪境，冰灵根修士在此闭关。',
    ' <%= user %> 初入宗门时，持外门令牌一枚。',
    '',
  ].join('\n');
  const baseHash = 'sha256:' + createHash('sha256').update(body).digest('hex');
  const original = worldbookEntity();
  const withBody = (content: string) => ({ ...original, worldbook: { ...original.worldbook, content } });

  function textReplacementOf(
    effect: ReviewReplacementEntryRawTransport['effect'],
  ): ReviewReplacementEntryRawTransport {
    return {
      entryId,
      contentVersion: 4,
      type: 'worldbook',
      operation: 'replace',
      target: { packageId: 'daoyuan.core', entryId: 'daoyuan.worldbook.shijie' },
      textPatch: { baseVersion: '5.4.0', baseHash, diff },
      effect,
    };
  }

  const lines = () => screen.getByRole('group', { name: translate(uiMessages, 'en', 'lineChanges') });
  const twoUnchanged = translate(uiMessages, 'en', 'unchangedLines', { count: '2' });

  it('draws a body edit made against another original as written, with its counts', () => {
    render(<ReplacementEntryView entry={textReplacementOf({
      status: 'patch-invalid',
      ownerVersion: '5.5.0',
      original: withBody(body),
      failure: { reason: 'text-base-mismatch', pointer: '/worldbook/content', baseVersion: '5.4.0' },
    })} submissionId={submissionId} />);

    expect(fact(baseVersion)).toHaveTextContent('5.4.0');
    expect(fact(t('replacemententry.originalBodyHash'))).toHaveTextContent(/^[a-f0-9]{12}…[a-f0-9]{8}$/u);
    expect(screen.getByRole('heading', { name: t('replacemententry.bodyEdit') })).toBeVisible();
    expect(screen.getByText('+2')).toBeVisible();
    expect(screen.getByText('−1')).toBeVisible();
    expect(screen.getByText(t('replacemententry.bodyEditMismatch', { version: '5.4.0', ownerVersion: '5.5.0' }))).toBeVisible();
    expect(lines()).toHaveTextContent('修士以灵根入道，分练气、筑基、金丹、元婴四境。');
    // The body it was made against is not here to count the lines after the hunk.
    expect(lines()).not.toHaveTextContent(twoUnchanged);
    fireEvent.click(screen.getByText(t('replacemententry.signedTextPatch')));
    expect(codeOf('Diff')).toContain(baseHash);
  });

  it('applies a body edit to the original it was made against when the patch fails elsewhere', () => {
    render(<ReplacementEntryView entry={textReplacementOf({
      status: 'patch-invalid',
      ownerVersion: '5.4.0',
      original: withBody(body),
      failure: { reason: 'content-invalid', issues: [{ pointer: '/worldbook/keys', message: 'Too many keys' }] },
    })} submissionId={submissionId} />);

    expect(fact(baseVersion)).toBeUndefined();
    expect(screen.getByText(t('replacemententry.bodyEditApplied', { version: '5.4.0' }))).toBeVisible();
    expect(screen.getByText('+2')).toBeVisible();
    expect(screen.getByText('−1')).toBeVisible();
    expect(lines()).toHaveTextContent(twoUnchanged);
  });

  it('shows the effective change of the body as a line diff', () => {
    render(<ReplacementEntryView entry={textReplacementOf({
      status: 'patched',
      ownerVersion: '5.4.0',
      original: withBody(body),
      result: withBody(edited),
    })} submissionId={submissionId} />);

    expect(screen.getByText(t('replacemententry.fieldCountOne'))).toBeVisible();
    expect(fact(baseVersion)).toBeUndefined();
    expect(screen.queryByText(t('replacemententry.bodyEdit'))).not.toBeInTheDocument();
    expect(screen.queryByRole('group', { name: t('replacemententry.original') })).not.toBeInTheDocument();
    expect(screen.getByText('+2')).toBeVisible();
    expect(lines()).toHaveTextContent(twoUnchanged);
  });
});
