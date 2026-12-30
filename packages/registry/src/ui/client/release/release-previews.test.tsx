/** @vitest-environment jsdom */

import { fireEvent, render, screen, within } from '@testing-library/react';
import { runPromise } from '@daoyuan/effect-kit/run';
import * as Effect from 'effect/Effect';
import { describe, expect, it, vi } from 'vitest';

import { builtinDlcs, cardBuiltinRegexes, BUNDLE_CORE_VERSION, DAOYUAN_CORE_ID } from '@daoyuan/content/workshop-identity';
import { workshopModalAssetCodecV4 } from '@daoyuan/domain/modal-asset';
import { translate } from '@daoyuan/i18n/core';
import { modalMessages } from '@daoyuan/modal/messages';
import { ReleaseImagesByUrl } from '@daoyuan/registry/domain/modal-entry-presentation';
import type { ConsumerReleaseEntryDetail } from '@daoyuan/registry/domain/release-document-presentation';
import { registryMessages } from '@daoyuan/registry/messages';
import { createWorkshopModalTestDocument } from '@daoyuan/registry/testing/modal-asset-fixture';
import {
  WorkshopConsumerRegistryContext,
  type WorkshopConsumerRegistryContextValue,
} from '@daoyuan/registry/ui/client/session/WorkshopConsumerRegistryContext';
import { entryKindLabel } from '@daoyuan/release-presentation/domain/entry-kinds';

import { loadReleasePreview } from './release-previews';

// Shiki colours the code some time after it shows, which plain code does not wait for.
vi.mock('@daoyuan/ui/code-block-highlighter', () => ({ highlightCodeTokens: () => Effect.never }));

const t = (key: keyof typeof registryMessages.en) => translate(registryMessages, 'en', key);
const modalT = (key: keyof typeof modalMessages.en) => translate(modalMessages, 'en', key);

const packageId = 'dlc:daoyuan.consumer_content';
const version = '1.0.0';
const entryId = 'entry_018f0000-0000-7000-8000-000000000001';
const targetEntryId = 'entry_018f0000-0000-7000-8000-000000000002';
const bodyImageUrl = 'https://workshop-content.example/body-only.webp';

const document = createWorkshopModalTestDocument();
const worldbook: ConsumerReleaseEntryDetail = {
  presentation: 'modal',
  entryId,
  imagesByUrl: new ReleaseImagesByUrl([{ url: bodyImageUrl, width: 150, height: 200 }]),
  asset: workshopModalAssetCodecV4.encode({
    type: 'workshop', packageId, version, entryId, entryType: 'worldbook',
    document: { ...document, images: [], worldbook: { ...document.worldbook, content: `![Body image](${bodyImageUrl})` } },
  }),
};

const resource = (entry: Pick<Extract<ConsumerReleaseEntryDetail, { presentation: 'resource' }>['entry'], 'type' | 'content'>) => ({
  presentation: 'resource', entryId, entry: { ...entry, operation: 'add', defaultEnabled: true },
}) as ConsumerReleaseEntryDetail;

const regex = resource({ type: 'regex', content: {
  id: '00000000-0000-4000-8000-000000000001', scriptName: 'Names', disabled: false, runOnEdit: false,
  findRegex: '/a/g', trimStrings: [], replaceString: 'b', placement: [1], substituteRegex: 0,
  minDepth: null, maxDepth: null, markdownOnly: true, promptOnly: false,
} });
const script = resource({ type: 'script', content: {
  name: 'Round counter', enabled: true, content: 'run()', info: '',
  button: { enabled: true, buttons: [] }, data: {}, export_with: { data: true, button: true },
} });
const preset: ConsumerReleaseEntryDetail = {
  presentation: 'opening-preset', entryId,
  preset: { displayName: 'Moonlit start', scope: 'partial', values: { opening: { kind: 'fixed', text: 'Dusk.' } } },
};
const change = (target: Readonly<{ packageId: string; entryId: string }>): ConsumerReleaseEntryDetail => ({
  presentation: 'change', entryId, kind: 'regex', target, edits: { patch: [{ op: 'remove', path: '/trimStrings/0' }] },
});

/** The signed Registry index: it lists one work, and a built-in one under a name of its own. */
const listedNames: Readonly<Record<string, string>> = { 'dlc:daoyuan.listed': '灵兽图鉴', [builtinDlcs[0]!.packageId]: 'Index name' };
const session = {
  consumerRegistry: { packageName: (id: string) => listedNames[id] ?? null },
} as unknown as WorkshopConsumerRegistryContextValue;

async function openPreview(detail: ConsumerReleaseEntryDetail, onClose = vi.fn()): Promise<HTMLElement> {
  const preview = await runPromise(loadReleasePreview({ kind: 'entry-detail', projection: detail }));
  render(
    <WorkshopConsumerRegistryContext value={session}>
      {preview!({ work: { packageId, name: '伴生灵识', version, cover: null }, onClose })}
    </WorkshopConsumerRegistryContext>,
  );
  return screen.getByRole('dialog');
}

describe('the preview of a release entry', () => {
  it.each([
    ['worldbook', worldbook, document.displayName],
    ['regex', regex, 'Names'],
    ['script', script, 'Round counter'],
    ['openingPreset', preset, 'Moonlit start'],
  ] as const)('opens a %s under its name and kind', async (kind, detail, name) => {
    const dialog = await openPreview(detail);

    expect(dialog).toHaveAccessibleName(name);
    expect(within(dialog).getByText(entryKindLabel(kind, 'en'))).toBeVisible();
  });

  it('shows an image of the release inside the text of an entry', async () => {
    await openPreview(worldbook);

    expect(await screen.findByRole('img', { name: 'Body image' })).toHaveAttribute('src', bodyImageUrl);
  });

  it.each([['worldbook', worldbook], ['regex', regex], ['script', script]] as const)(
    'names the work, its release and the %s in the details card',
    async (_kind, detail) => {
      const dialog = await openPreview(detail);
      fireEvent.click(within(dialog).getByRole('button', { name: modalT('entryInfo') }));

      const card = await screen.findByRole('dialog', { name: modalT('entryInfo') });
      for (const text of ['伴生灵识', version, entryId]) expect(within(card).getByText(text)).toBeInTheDocument();
    },
  );

  it.each([
    ['the close button', () => fireEvent.click(screen.getByRole('button', { name: modalT('closeDetails') }))],
    ['Escape', () => fireEvent.keyDown(window.document, { key: 'Escape' })],
  ])('asks to close from %s', async (_way, close) => {
    const onClose = vi.fn();
    await openPreview(regex, onClose);

    close();

    expect(onClose).toHaveBeenCalledOnce();
  });
});

describe('the preview of a change', () => {
  it.each([
    ['the card itself', DAOYUAN_CORE_ID, t('daoyuan_core')],
    ['a built-in DLC, whatever the index calls it', builtinDlcs[0]!.packageId, builtinDlcs[0]!.displayName],
    ['a listed work', 'dlc:daoyuan.listed', '灵兽图鉴'],
    ['a work no one lists', 'dlc:daoyuan.unlisted', ''],
  ])('names its target work: %s', async (_case, targetPackageId, name) => {
    const dialog = await openPreview(change({ packageId: targetPackageId, entryId: targetEntryId }));

    expect(within(dialog).getAllByRole('definition')[0]).toHaveTextContent(`${name} ${targetPackageId}`.trim(), { normalizeWhitespace: true });
  });

  it('takes the name of a built-in Regex as its title', async () => {
    const [id, [, name]] = [...cardBuiltinRegexes(BUNDLE_CORE_VERSION)][0]!;

    expect(await openPreview(change({ packageId: DAOYUAN_CORE_ID, entryId: id }))).toHaveAccessibleName(name);
  });

  it('gives the ID of its target in the details card', async () => {
    const dialog = await openPreview(change({ packageId: 'dlc:daoyuan.listed', entryId: targetEntryId }));
    fireEvent.click(within(dialog).getByRole('button', { name: modalT('entryInfo') }));

    expect(within(await screen.findByRole('dialog', { name: modalT('entryInfo') })).getByText(targetEntryId)).toBeInTheDocument();
  });
});
