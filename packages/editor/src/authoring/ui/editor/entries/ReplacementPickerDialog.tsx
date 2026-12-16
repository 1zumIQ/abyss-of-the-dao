'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogClose } from '@daoyuan/ui/dialog';
import { FeedbackHint } from '@daoyuan/ui/feedback';
import { Field, FieldDescription, FieldLabel } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import {
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { useMemo, useState } from 'react';
import useSWR from 'swr';

import type { WorkshopDraftEntry as KindedDraftEntry } from '@daoyuan/domain/entry-content';
import type { WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import type { AuthoringRelationTarget } from '../../api/relations';
import { listReplacementTargets } from '../../api/replacements';
import { authoringDataKeys } from '../../data-keys';
import { presentAuthoringFailureNotice } from '../../failures';
import { useRegistryTargetSearch } from '../data/relations-data';
import { retryRead } from '../data/retry-read';
import { messages as relationMessages } from '../relations/messages';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import { entryTypeLabel } from './kinds';
import { messages } from './messages';

/** The entry kinds of the current entry-content version. */
type WorkshopEntryKind = KindedDraftEntry['type'];

export type ReplacementPick = Readonly<{
  type: WorkshopEntryKind;
  target: WorkshopEntryPatchTarget;
  ownerVersion: string;
}>;

function ownerLabel(target: AuthoringRelationTarget, coreLabel: string): string {
  return target.kind === 'core' ? coreLabel : `${target.latestRelease.displayName} (${target.targetId})`;
}

/**
 * Chooses the entry a replacement patches by its stable identity: an owner
 * (DaoYuan Core or a published package) from the public directory, one of its
 * published versions and one of that version's entries.
 */
function ReplacementPickerSession({
  draftId,
  scriptEditingEnabled,
  creating,
  onPick,
}: Readonly<{
  draftId: string;
  scriptEditingEnabled: boolean;
  creating: boolean;
  onPick: (pick: ReplacementPick) => Promise<void>;
}>) {
  const translateCopy = useTranslations(messages);
  const translateRelation = useTranslations(relationMessages);
  const { locale } = useLocale();
  const [query, setQuery] = useState('daoyuan.core');
  const search = useRegistryTargetSearch(query);
  const owners = search.data ?? [];
  const [ownerId, setOwnerId] = useState<string | null>(null);
  const owner = owners.find((candidate) => candidate.targetId === ownerId) ?? owners[0];
  const [chosenVersion, setChosenVersion] = useState<string | null>(null);
  const ownerVersion = chosenVersion !== null && owner?.availableVersions.includes(chosenVersion)
    ? chosenVersion
    : owner?.availableVersions[0] ?? null;
  const targets = useSWR(
    owner && ownerVersion ? authoringDataKeys.replacementTargets(owner.targetId, ownerVersion) : null,
    () => listReplacementTargets(draftId, owner!.targetId, ownerVersion!),
    { revalidateOnFocus: false, revalidateOnReconnect: false },
  );
  const [filter, setFilter] = useState('');
  const normalizedFilter = filter.trim().toLocaleLowerCase(locale);
  const entries = useMemo(() => (targets.data?.entries ?? []).filter((entry) => (
    (scriptEditingEnabled || !editorEntryKind(entry.kind).requiresScriptEditing) && (normalizedFilter === ''
    || entry.label.toLocaleLowerCase(locale).includes(normalizedFilter)
    || entry.entryId.toLocaleLowerCase(locale).includes(normalizedFilter))
  )), [locale, normalizedFilter, targets.data, scriptEditingEnabled]);
  const [entryId, setEntryId] = useState<string | null>(null);
  const entry = entries.find((candidate) => candidate.entryId === entryId) ?? entries[0];
  const [error, setError] = useState<unknown>(null);

  function confirm() {
    return runPromise(Effect.gen(function* () {
      if (!owner || !ownerVersion || !entry || creating) return;
      setError(null);
      yield* awaitPort(onPick({
        type: entry.kind,
        target: { packageId: owner.targetId, entryId: entry.entryId },
        ownerVersion,
      })).pipe(Effect.catch((caught) => Effect.sync(() => { setError(caught); })));
    }));
  }

  return (
    <WorkshopModalContent className="c-entries-import">
      <WorkshopOverlayHeader>
        <WorkshopModalTitle>{translateCopy('entryworkspace.replaceExisting')}</WorkshopModalTitle>
        <WorkshopModalDescription>{translateCopy('replacementpicker.description')}</WorkshopModalDescription>
      </WorkshopOverlayHeader>
      <WorkshopOverlayBody className="c-entries-import__body">
        <div className="c-entries-import__input">
          <Field>
            <FieldLabel htmlFor="replacement-owner-search">{translateCopy('replacementpicker.owner')}</FieldLabel>
            <Input
              id="replacement-owner-search"
              value={query}
              autoCapitalize="none"
              spellCheck={false}
              placeholder={translateCopy('replacementpicker.ownerSearch')}
              disabled={creating}
              onChange={(event) => {
                setQuery(event.currentTarget.value);
                setOwnerId(null);
                setChosenVersion(null);
                setEntryId(null);
              }}
            />
            <NativeSelect
              aria-label={translateCopy('replacementpicker.owner')}
              disabled={creating || owners.length === 0}
              value={owner?.targetId ?? ''}
              onChange={(event) => {
                setOwnerId(event.currentTarget.value);
                setChosenVersion(null);
                setEntryId(null);
              }}
            >
              {owners.map((candidate) => (
                <NativeSelectOption key={candidate.targetId} value={candidate.targetId}>
                  {ownerLabel(candidate, translateRelation('relationspreview.daoyuanCore'))}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription role="status">
              {search.isLoading
                ? translateCopy('replacementpicker.searching')
                : owners.length === 0 && search.normalizedQuery !== ''
                  ? translateCopy('replacementpicker.noOwners')
                  : null}
            </FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="replacement-owner-version">{translateCopy('replacementpicker.version')}</FieldLabel>
            <NativeSelect
              id="replacement-owner-version"
              disabled={creating || !owner}
              value={ownerVersion ?? ''}
              onChange={(event) => {
                setChosenVersion(event.currentTarget.value);
                setEntryId(null);
              }}
            >
              {(owner?.availableVersions ?? []).map((version) => (
                <NativeSelectOption key={version} value={version}>{version}</NativeSelectOption>
              ))}
            </NativeSelect>
          </Field>
          <Field>
            <FieldLabel htmlFor="replacement-entry">{translateCopy('replacementpicker.entry')}</FieldLabel>
            <Input
              aria-label={translateCopy('replacementpicker.filter')}
              value={filter}
              placeholder={translateCopy('replacementpicker.filter')}
              disabled={creating || !targets.data}
              onChange={(event) => {
                setFilter(event.currentTarget.value);
                setEntryId(null);
              }}
            />
            <NativeSelect
              id="replacement-entry"
              disabled={creating || entries.length === 0}
              value={entry?.entryId ?? ''}
              onChange={(event) => setEntryId(event.currentTarget.value)}
            >
              {entries.map((candidate) => (
                <NativeSelectOption key={candidate.entryId} value={candidate.entryId}>
                  {`${entryTypeLabel(candidate.kind, locale)} · ${candidate.label} (${candidate.entryId})`}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <FieldDescription role="status">
              {targets.isLoading
                ? translateCopy('replacementpicker.loadingEntries')
                : targets.error
                  ? presentAuthoringFailureNotice({ error: targets.error, fallbackKey: 'replacementpicker.entriesUnavailable' }, messages, locale)
                  : targets.data && entries.length === 0
                    ? translateCopy('replacementpicker.noEntries')
                    : null}
            </FieldDescription>
            {targets.error ? (
              <Button type="button" size="sm" variant="outline" onClick={() => { retryRead(() => targets.mutate()); }}>
                {translateCopy('replacemententry.retry')}
              </Button>
            ) : null}
          </Field>
        </div>
      </WorkshopOverlayBody>
      <WorkshopOverlayFooter>
        {error !== null ? (
          <FeedbackHint
            label={translateCopy('entryworkspace.replaceExisting')}
            message={presentAuthoringFailureNotice({ error, fallbackKey: 'replacementpicker.failed' }, messages, locale)}
          />
        ) : null}
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={creating}>{translateCopy('replacementpicker.cancel')}</Button>
        </DialogClose>
        <Button type="button" disabled={creating || !entry || !ownerVersion} onClick={() => void confirm()}>
          {creating ? <LoadingIcon data-icon="inline-start" /> : null}
          {translateCopy('replacementpicker.confirm')}
        </Button>
      </WorkshopOverlayFooter>
    </WorkshopModalContent>
  );
}

export function ReplacementPickerDialog({
  draftId,
  scriptEditingEnabled,
  open,
  creating,
  onOpenChange,
  onPick,
}: Readonly<{
  draftId: string;
  scriptEditingEnabled: boolean;
  open: boolean;
  creating: boolean;
  onOpenChange: (open: boolean) => void;
  onPick: (pick: ReplacementPick) => Promise<void>;
}>) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!creating || nextOpen) onOpenChange(nextOpen);
      }}
    >
      {open ? <ReplacementPickerSession draftId={draftId} scriptEditingEnabled={scriptEditingEnabled} creating={creating} onPick={onPick} /> : null}
    </Dialog>
  );
}
