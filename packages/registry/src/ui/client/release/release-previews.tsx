'use client';

import { isWorkshopScriptEntry } from '@daoyuan/domain/entry-content/facts';
import type { WorkshopConsumerReleaseContentClient } from '@daoyuan/registry/client';
import type { ConsumerReleaseEntryDetail } from '@daoyuan/registry/domain/release-document-presentation';
import type { PreviewWork } from '@daoyuan/release-presentation/ui/client/entry-preview/EntryModalFrame';
import * as Effect from 'effect/Effect';
import type { ReactElement } from 'react';

import { releaseDialog } from '../release-dialog';

/** Draws one detail in its preview. */
export type ReleasePreview = (page: Readonly<{ work: PreviewWork; onClose(): void }>) => ReactElement;

// Each preview loads apart: only an entity needs the media stage, and only a change the line diff.
const operation = 'query_release_document';
const entityPreview = releaseDialog(operation, () => import('../WorkshopEntryModalContent'));
const changePreview = releaseDialog(operation, () => import('./ChangeModal'));
const regexPreview = releaseDialog(operation, () => import('@daoyuan/release-presentation/ui/client/entry-preview/RegexEntry'));
const scriptPreview = releaseDialog(operation, () => import('@daoyuan/release-presentation/ui/client/entry-preview/ScriptEntry'));
const presetPreview = releaseDialog(operation, () => import('@daoyuan/release-presentation/ui/client/entry-preview/OpeningPresetModal'));
const stylePreview = releaseDialog(operation, () => import('@daoyuan/release-presentation/ui/client/entry-preview/StyleFileModal'));

function loadEntryPreview(detail: ConsumerReleaseEntryDetail) {
  const { entryId } = detail;
  switch (detail.presentation) {
    case 'modal':
      return entityPreview.pipe(Effect.map(({ WorkshopEntryModalContent }): ReleasePreview => ({ onClose, work }) => (
        <WorkshopEntryModalContent asset={detail.asset} imagesByUrl={detail.imagesByUrl} onRequestClose={onClose} work={work} />
      )));
    case 'change':
      return changePreview.pipe(Effect.map(({ ChangeModal }): ReleasePreview => (page) => <ChangeModal {...page} detail={detail} />));
    case 'opening-preset':
      return presetPreview.pipe(Effect.map(({ OpeningPresetModal }): ReleasePreview => ({ onClose }) => (
        <OpeningPresetModal resetKey={`opening-preset:${entryId}`} onClose={onClose} preset={detail.preset} />
      )));
    case 'resource': {
      const { entry } = detail;
      return isWorkshopScriptEntry(entry)
        ? scriptPreview.pipe(Effect.map(({ ScriptEntryModal }): ReleasePreview => ({ onClose, work }) => (
          <ScriptEntryModal
            resetKey={entryId}
            onClose={onClose}
            source={{ work, entryId }}
            fragmentIdPrefix={`${entryId}-`}
            script={entry.content}
          />
        )))
        : regexPreview.pipe(Effect.map(({ RegexEntryModal }): ReleasePreview => ({ onClose, work }) => (
          <RegexEntryModal resetKey={entryId} onClose={onClose} source={{ work, entryId }} regex={entry.content} />
        )));
    }
  }
}

/** The preview a read opens, once its code has loaded; null for a page of a list. */
export function loadReleasePreview(
  view: Awaited<ReturnType<WorkshopConsumerReleaseContentClient['query']>>,
): Effect.Effect<ReleasePreview | null, Effect.Error<typeof stylePreview>> {
  if (view.kind === 'entry-detail') return loadEntryPreview(view.projection);
  if (view.kind !== 'style-detail') return Effect.succeed(null);
  const { css, path } = view.projection;
  return stylePreview.pipe(Effect.map(({ StyleFileModal }): ReleasePreview => ({ onClose }) => (
    <StyleFileModal resetKey={path} onClose={onClose} path={path} css={css} />
  )));
}
