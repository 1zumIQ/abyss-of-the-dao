'use client';
import type { WorkshopEntryKind } from '@daoyuan/domain/entry-content';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogClose, DialogContent, DialogDescription, DialogTitle } from '@daoyuan/ui/dialog';
import { FeedbackHint } from '@daoyuan/ui/feedback';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { NativeSelect, NativeSelectOption } from '@daoyuan/ui/native-select';
import { isSearchShortcut } from '@daoyuan/ui/search-shortcut';
import { Lock, Package } from 'lucide-react';
import { useMemo, useRef, useState } from 'react';
import useSWR from 'swr';

import { workshopEntryPatchTargetKey, type WorkshopEntryPatchTarget } from '@daoyuan/domain/entry-patch';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { AuthoringFailureReport } from '../../components/AuthoringFailureReport';
import type { AuthoringRelationTarget } from '../../api/relations';
import { listReplacementTargets } from '../../api/replacements';
import { authoringDataKeys } from '../../data-keys';
import { presentAuthoringFailureNotice, settleAuthoringFailures } from '../../failures';
import { useRegistryTargetSearch } from '../data/relations-data';
import { retryRead } from '../data/retry-read';
import { targetLabel } from '../relations/CommonRelationShortcuts';
import { editorEntryKind } from '@daoyuan/editor/domain/kinds';
import type { EntryListItem } from './entry-collection';
import { EntryTypeIcon } from './EntryOrderGroup';
import { Tip } from './kinds/field-ui';
import { entryTypeLabel } from './kinds/presentation';
import { messages } from './messages';
import { FilterMenu, matchesEntrySearch, SearchField } from './SearchField';

export type ReplacementPick = Readonly<{
  type: WorkshopEntryKind;
  target: WorkshopEntryPatchTarget;
  ownerVersion: string;
}>;

/** With nothing typed, the package list offers DaoYuan Core. */
const DEFAULT_OWNER_QUERY = 'daoyuan.core';

type TypeFilter = WorkshopEntryKind | 'all';

/**
 * Chooses the entry a replacement patches by its stable identity. Left: the
 * owner (DaoYuan Core or a published package) from the public directory and
 * the version the change is pinned to. Right: that version's entries. Entries
 * this draft already changes stay listed, marked, and open that change.
 */
function ReplacementPickerSession({
  scriptEditingEnabled,
  creating,
  replacements,
  onOpenReplacement,
  onPick,
}: Readonly<{
  scriptEditingEnabled: boolean;
  creating: boolean;
  replacements: readonly EntryListItem[];
  onOpenReplacement: (entryId: string) => void;
  onPick: (pick: ReplacementPick) => Promise<void>;
}>) {
  const translateCopy = useTranslations(messages);
  const { locale } = useLocale();
  const [ownerQuery, setOwnerQuery] = useState('');
  const search = useRegistryTargetSearch(ownerQuery.trim() === '' ? DEFAULT_OWNER_QUERY : ownerQuery);
  const owners = search.data ?? [];
  // The chosen owner stays chosen while another search runs.
  const [chosenOwner, setChosenOwner] = useState<AuthoringRelationTarget | null>(null);
  const owner = chosenOwner ?? owners[0];
  const [chosenVersion, setChosenVersion] = useState<string | null>(null);
  const ownerVersion = chosenVersion !== null && owner?.availableVersions.includes(chosenVersion)
    ? chosenVersion
    : owner?.availableVersions[0] ?? null;
  const targets = useSWR(
    owner && ownerVersion ? authoringDataKeys.replacementTargets(owner.targetId, ownerVersion) : null,
    () => listReplacementTargets(owner!.targetId, ownerVersion!),
    { revalidateIfStale: false, revalidateOnFocus: false, revalidateOnReconnect: false },
  );
  const targetsError: unknown = targets.error;
  const [query, setQuery] = useState('');
  const [type, setType] = useState<TypeFilter>('all');
  const [entryId, setEntryId] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const entrySearchRef = useRef<HTMLInputElement>(null);

  const all = useMemo(() => (targets.data?.entries ?? []).filter((entry) => (
    scriptEditingEnabled || !editorEntryKind(entry.kind).requiresScriptEditing
  )), [targets.data, scriptEditingEnabled]);
  const shown = all.filter((entry) => (
    (type === 'all' || entry.kind === type) && matchesEntrySearch(query, entry.label, entry.entryId)
  ));
  const changed = useMemo(() => new Map(replacements.flatMap((entry) => (
    entry.operation === 'replace' ? [[workshopEntryPatchTargetKey(entry.target), entry.entryId] as const] : []
  ))), [replacements]);
  const changeOf = (candidateId: string) => (owner ? changed.get(workshopEntryPatchTargetKey({ packageId: owner.targetId, entryId: candidateId })) : undefined);
  const entry = all.find((candidate) => candidate.entryId === entryId && changeOf(candidate.entryId) === undefined);
  const kinds = [...new Set(all.map((candidate) => candidate.kind))];

  const ownerName = (target: AuthoringRelationTarget) => targetLabel(target, locale);
  const entriesTitle = owner && ownerVersion ? `${ownerName(owner)} ${ownerVersion}` : translateCopy('replacementpicker.entries');
  const typeLabel = type === 'all'
    ? translateCopy('replacementpicker.filterByType')
    : translateCopy('browser.typeIs', { value1: entryTypeLabel(type, locale) });
  const foot = entry && owner && ownerVersion
    ? translateCopy('replacementpicker.pinnedTo', { value1: entry.entryId, value2: ownerName(owner), value3: ownerVersion })
    : translateCopy('replacementpicker.pickHint');
  const confirmLabel = entry
    ? translateCopy('replacementpicker.confirmNamed', { value1: entry.label })
    : translateCopy('replacementpicker.confirm');

  function chooseOwner(next: AuthoringRelationTarget) {
    setChosenOwner(next);
    setChosenVersion(null);
    setEntryId(null);
    setQuery('');
  }

  function confirm() {
    return runPromise(Effect.gen(function* () {
      if (!owner || !ownerVersion || !entry || creating) return;
      setError(null);
      yield* awaitPort(onPick({
        type: entry.kind,
        target: { packageId: owner.targetId, entryId: entry.entryId },
        ownerVersion,
      })).pipe(settleAuthoringFailures, Effect.catch((caught) => Effect.sync(() => { setError(caught); })));
    }));
  }

  return (
    <DialogContent
      className="c-rp"
      closeLabel={translateCopy('browser.close')}
      onEscapeKeyDown={(event) => {
        if (creating) event.preventDefault();
      }}
      onInteractOutside={(event) => {
        if (creating) event.preventDefault();
      }}
      onKeyDown={(event) => {
        // "/" focuses the entry search from anywhere in the dialog outside a text field.
        if (!isSearchShortcut(event)) return;
        if (!entrySearchRef.current || entrySearchRef.current.disabled) return;
        event.preventDefault();
        entrySearchRef.current.focus();
      }}
    >
      <div className="c-rp__intro">
        <DialogTitle>{translateCopy('entryworkspace.replaceExisting')}</DialogTitle>
        <DialogDescription>{translateCopy('replacementpicker.description')}</DialogDescription>
      </div>
      <div className="c-rp__body">
        <section className="c-rp__pkgs" aria-label={translateCopy('replacementpicker.package')}>
          <div className="c-rp__head"><span className="c-label">{translateCopy('replacementpicker.package')}</span></div>
          <SearchField
            value={ownerQuery}
            placeholder={translateCopy('replacementpicker.packageSearch')}
            label={translateCopy('replacementpicker.packageSearchLabel')}
            disabled={creating}
            onChange={setOwnerQuery}
          />
          <ul className="c-rp__pkg-list">
            {owners.map((candidate) => {
              const current = candidate.targetId === owner?.targetId;
              const name = ownerName(candidate);
              return (
                <li key={candidate.targetId}>
                  <button
                    type="button"
                    className={current ? 'c-rp-pkg is-current' : 'c-rp-pkg'}
                    aria-pressed={current}
                    disabled={creating}
                    onClick={() => { if (!current) chooseOwner(candidate); }}
                  >
                    <span className="c-rp-pkg__icon"><Package aria-hidden="true" /></span>
                    <span className="c-rp-pkg__text">
                      <Tip content={name}><b tabIndex={-1}>{name}</b></Tip>
                      <small>{candidate.kind === 'package' ? candidate.publisher?.currentDisplayName ?? candidate.targetId : candidate.targetId}</small>
                    </span>
                    <Badge variant="outline">
                      {candidate.kind === 'core'
                        ? translateCopy('replacementpicker.kindCore')
                        : candidate.type === 'dlc'
                          ? translateCopy('drafteditorshellcontent.officialDlc')
                          : translateCopy('drafteditorshellcontent.communityMod')}
                    </Badge>
                    <small className="c-rp-pkg__ver">{candidate.availableVersions[0]}</small>
                  </button>
                </li>
              );
            })}
          </ul>
          {search.error ? (
            <div className="c-hint" role="alert">
              <p>{presentAuthoringFailureNotice({ error: search.error, fallbackKey: 'replacementpicker.ownersUnavailable' }, messages, locale)}</p>
              <AuthoringFailureReport error={search.error} operation="list_targets" />
              <Button type="button" size="sm" variant="outline" disabled={search.isValidating} onClick={() => { retryRead(() => search.mutate()); }}>
                {translateCopy('replacemententry.retry')}
              </Button>
            </div>
          ) : search.isLoading || owners.length === 0 ? (
            <p className="c-hint" role="status">
              {search.isLoading ? translateCopy('replacementpicker.searching') : translateCopy('replacementpicker.noOwners')}
            </p>
          ) : null}
          <div className="c-field c-rp__version">
            <label className="c-label" htmlFor="replacement-owner-version">{translateCopy('replacementpicker.version')}</label>
            <NativeSelect
              id="replacement-owner-version"
              disabled={creating || !owner}
              value={ownerVersion ?? ''}
              onChange={(event) => {
                setChosenVersion(event.currentTarget.value);
                setEntryId(null);
              }}
            >
              {(owner?.availableVersions ?? []).map((version, index) => (
                <NativeSelectOption key={version} value={version}>
                  {index === 0 ? translateCopy('replacementpicker.latestVersion', { value1: version }) : version}
                </NativeSelectOption>
              ))}
            </NativeSelect>
            <p className="c-hint">{translateCopy('replacementpicker.versionHint')}</p>
          </div>
        </section>
        <section className="c-rp__entries" aria-label={translateCopy('replacementpicker.entries')}>
          <div className="c-rp__head">
            <Tip content={entriesTitle}><span className="c-label" tabIndex={-1}>{entriesTitle}</span></Tip>
            {targets.data ? (
              <small>
                {shown.length === all.length
                  ? all.length === 1
                    ? translateCopy('browser.entriesCountOne')
                    : translateCopy('browser.entriesCount', { value1: String(all.length) })
                  : translateCopy('browser.countOf', { value1: String(shown.length), value2: String(all.length) })}
              </small>
            ) : null}
          </div>
          <SearchField
            inputRef={entrySearchRef}
            value={query}
            placeholder={translateCopy('replacementpicker.entrySearch')}
            label={translateCopy('replacementpicker.entrySearchLabel')}
            disabled={creating || !targets.data}
            shortcut
            onChange={setQuery}
            end={(
              <FilterMenu
                label={typeLabel}
                heading={translateCopy('entryworkspace.newEntryType')}
                value={type}
                active={type !== 'all'}
                disabled={creating || !targets.data}
                options={[
                  {
                    value: 'all',
                    label: translateCopy('replacementpicker.typeOption', { value1: translateCopy('entryworkspace.allTypes'), value2: String(all.length) }),
                  },
                  ...kinds.map((kind) => ({
                    value: kind,
                    label: translateCopy('replacementpicker.typeOption', {
                      value1: entryTypeLabel(kind, locale),
                      value2: String(all.filter((candidate) => candidate.kind === kind).length),
                    }),
                  })),
                ]}
                onChange={setType}
              />
            )}
          />
          {targets.data ? (
            shown.length > 0 ? (
              <ul className="c-rp__list" role="radiogroup" aria-label={translateCopy('replacementpicker.entryList')}>
                {shown.map((candidate) => {
                  const change = changeOf(candidate.entryId);
                  const picked = candidate.entryId === entry?.entryId;
                  const body = (
                    <>
                      <span className="c-row__icon"><EntryTypeIcon type={candidate.kind} /></span>
                      <span className="c-rp-row__text">
                        <Tip content={candidate.label}><b tabIndex={-1}>{candidate.label}</b></Tip>
                        <small>{entryTypeLabel(candidate.kind, locale)}</small>
                      </span>
                      <Tip content={candidate.entryId}><code tabIndex={-1}>{candidate.entryId}</code></Tip>
                    </>
                  );
                  return (
                    <li key={candidate.entryId} className={`c-rp-row${change ? ' is-taken' : ''}${picked ? ' is-picked' : ''}`}>
                      {change ? (
                        <button
                          type="button"
                          className="c-rp-row__pick"
                          aria-label={translateCopy('replacementpicker.openChange', { value1: candidate.label })}
                          disabled={creating}
                          onClick={() => onOpenReplacement(change)}
                        >
                          <Lock aria-hidden="true" />
                          {body}
                          <Badge variant="secondary">{translateCopy('replacementpicker.changed')}</Badge>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="c-rp-row__pick"
                          role="radio"
                          aria-checked={picked}
                          disabled={creating}
                          onClick={() => setEntryId(candidate.entryId)}
                        >
                          <span className="c-rp-row__radio" aria-hidden="true" />
                          {body}
                        </button>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <div className="c-list-empty">
                <p>{translateCopy('replacementpicker.noEntries')}</p>
                {all.length > 0 ? (
                  <Button type="button" size="sm" variant="outline" onClick={() => { setQuery(''); setType('all'); }}>
                    {translateCopy('replacementpicker.clearFilter')}
                  </Button>
                ) : null}
              </div>
            )
          ) : targetsError ? (
            <div className="c-list-empty" role="status">
              <p>{presentAuthoringFailureNotice({ error: targetsError, fallbackKey: 'replacementpicker.entriesUnavailable' }, messages, locale)}</p>
              <AuthoringFailureReport error={targetsError} operation="list_replacement_targets" />
              <Button type="button" size="sm" variant="outline" onClick={() => { retryRead(() => targets.mutate()); }}>
                {translateCopy('replacemententry.retry')}
              </Button>
            </div>
          ) : targets.isLoading ? (
            <p className="c-hint" role="status">{translateCopy('replacementpicker.loadingEntries')}</p>
          ) : null}
        </section>
      </div>
      <div className="c-rp__actions">
        {error !== null ? (
          <FeedbackHint
            label={translateCopy('entryworkspace.replaceExisting')}
            message={presentAuthoringFailureNotice({ error, fallbackKey: 'replacementpicker.failed' }, messages, locale)}
          >
            <AuthoringFailureReport error={error} operation="create_draft_replacement" />
          </FeedbackHint>
        ) : null}
        <Tip content={foot}><span className="c-rp__foot" tabIndex={-1}>{foot}</span></Tip>
        <DialogClose asChild>
          <Button type="button" variant="outline" disabled={creating}>{translateCopy('replacementpicker.cancel')}</Button>
        </DialogClose>
        <Tip content={confirmLabel}>
          <Button type="button" className="c-rp__confirm" disabled={creating || !entry || !ownerVersion} onClick={() => void confirm()}>
            {creating ? <LoadingIcon data-icon="inline-start" /> : null}
            <span>{confirmLabel}</span>
          </Button>
        </Tip>
      </div>
    </DialogContent>
  );
}

export function ReplacementPickerDialog({
  scriptEditingEnabled,
  open,
  creating,
  replacements,
  onOpenChange,
  onOpenReplacement,
  onPick,
}: Readonly<{
  scriptEditingEnabled: boolean;
  open: boolean;
  creating: boolean;
  /** The draft's entries that already change another package's entry. */
  replacements: readonly EntryListItem[];
  onOpenChange: (open: boolean) => void;
  /** Opens the draft's existing change to an entry. */
  onOpenReplacement: (entryId: string) => void;
  onPick: (pick: ReplacementPick) => Promise<void>;
}>) {
  return (
    <Dialog
      open={open}
      onOpenChange={(nextOpen) => {
        if (!creating || nextOpen) onOpenChange(nextOpen);
      }}
    >
      {open ? (
        <ReplacementPickerSession
          scriptEditingEnabled={scriptEditingEnabled}
          creating={creating}
          replacements={replacements}
          onOpenReplacement={onOpenReplacement}
          onPick={onPick}
        />
      ) : null}
    </Dialog>
  );
}
