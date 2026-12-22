'use client';
import { selectMessage, translate, type LocalizedText } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import type { MobileShellSearchRegistration } from '@daoyuan/ui/mobile-shell';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { Bot, Check, EyeOff, FileText, Sparkles } from 'lucide-react';
import { useState, type ReactNode } from 'react';

import {
  WIKI_REGENERATE_MAX_ENTRIES,
  type WikiBulkTarget,
  type WikiQueueFilter,
  type WikiQueueItem,
  type WikiQueueQuery,
  type WikiQueueView,
} from '@daoyuan/workshop-administration/domain';
import {
  wikiAdministrationRoute,
  wikiEntryAdministrationRoute,
  wikiPackageAdministrationRoute,
} from '@daoyuan/workshop-administration/routes';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { AdministrationNotice, type AdministrationNoticeState } from '../actions/administration-notice';
import { useAdministrationMutation } from '../actions/administration-mutation';
import { useModerationReasonAction } from '../actions/moderation-reason-action';
import { ModerationReasonDialog } from '../actions/moderation-reason-dialog';
import {
  AdministrationEmptyResults,
  AdministrationFilter,
  AdministrationList,
  AdministrationRowMenu,
  AdministrationRowMenuCopy,
  AdministrationRowMenuLink,
  AdministrationSearchField,
  AdministrationStackRow,
  AdministrationToolbar,
} from '../administration-list';
import { formatAdministrationDateTime } from '../format';
import { sendWikiBulkAction, WIKI_BULK_ACTION_REPORT } from './client';
import { messages } from './messages';
import { WikiGenerateDialog } from './WikiGenerateDialog';
import { useWikiNumber, WikiChipFilter, WikiTabs } from './wiki-destination';
import './wiki.css';

/** A filter-wide review mark or hide repeats until nothing it matches remains, within this bound. */
const BULK_ROUNDS = 100;

function entryTitle(item: WikiQueueItem): string {
  return item.head?.title ?? item.name ?? item.entryId;
}

function localized(key: keyof typeof messages.en, values: Record<string, string>): LocalizedText {
  return {
    en: translate(messages, 'en', key, values),
    zh: translate(messages, 'zh', key, values),
  };
}

type Selection = Readonly<{ key: string; ids: ReadonlySet<string>; all: boolean }>;

/**
 * The Wiki queues: a tab per queue with its count, a search with Work, Kind and Model filters,
 * then one page of entries with a checkbox column. A selection bar acts on the checked rows, or on
 * the whole queue once Select all widens it: Mark reviewed, Regenerate… and Hide….
 */
export function WikiQueue({
  actionsDisabled = false,
  generateOpen,
  onGenerateOpenChange,
  onReadModelChanged,
  pager,
  query,
  search,
  view,
}: Readonly<{
  actionsDisabled?: boolean;
  /** Whether the page head's Generate pages… dialog is open. */
  generateOpen: boolean;
  onGenerateOpenChange: (open: boolean) => void;
  onReadModelChanged?: () => void | Promise<unknown>;
  pager: ReactNode;
  query: WikiQueueQuery;
  search: MobileShellSearchRegistration;
  view: WikiQueueView;
}>) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const number = useWikiNumber();
  const filter: WikiQueueFilter = {
    queue: query.queue,
    search: query.search,
    packageRecordId: query.packageRecordId,
    kind: query.kind,
    model: query.model,
  };
  const href = (next: Partial<WikiQueueFilter>) => wikiAdministrationRoute({ ...filter, ...next });
  const filtered = query.search !== '' || query.packageRecordId !== null || query.kind !== 'all' || query.model !== null;

  const selectionKey = JSON.stringify(query);
  const [selection, setSelection] = useState<Selection>({ key: selectionKey, ids: new Set(), all: false });
  const selected = selection.key === selectionKey ? selection : { key: selectionKey, ids: new Set<string>(), all: false };
  const select = (ids: ReadonlySet<string>, all = false) => setSelection({ key: selectionKey, ids, all });
  const pageIds = view.items.map(({ entryId }) => entryId);
  const pageChecked = pageIds.length > 0 && pageIds.every((id) => selected.ids.has(id));
  const selectionCount = selected.all ? view.total : selected.ids.size;
  const checkedItems = selected.all ? [] : view.items.filter(({ entryId }) => selected.ids.has(entryId));
  const target: WikiBulkTarget = selected.all
    ? { type: 'filter', filter }
    : {
      type: 'entries',
      entries: checkedItems.map(({ entryId, head }) => ({ entryId, revisionId: head?.revisionId ?? null })),
    };

  const [notice, setNotice] = useState<AdministrationNoticeState | null>(null);
  /** Whether Regenerate… opened the dialog, on the checked rows. */
  const [regenerating, setRegenerating] = useState(false);
  // The work the dialog writes for: the checked rows' one work, else the Work filter's.
  const checkedWorks = new Set(checkedItems.map((item) => item.work.packageId));
  const filterWork = query.packageRecordId === null
    ? null
    : view.works.find(({ packageRecordId }) => packageRecordId === query.packageRecordId)?.packageId
      ?? view.items.find((item) => item.work.packageRecordId === query.packageRecordId)?.work.packageId
      ?? null;
  const contextPackageId = checkedWorks.size === 1 ? [...checkedWorks][0]! : checkedWorks.size > 1 ? null : filterWork;
  const review = useAdministrationMutation(onReadModelChanged);
  const busy = actionsDisabled || review.pending;

  function sendRounds(
    bulkTarget: WikiBulkTarget,
    action: { type: 'mark_reviewed' } | { type: 'hide'; reason: string },
    operationId: string,
  ): Promise<number> {
    return runPromise(Effect.gen(function* () {
      let changed = 0;
      for (let round = 0; round < BULK_ROUNDS; round += 1) {
        const result = yield* awaitPort(sendWikiBulkAction({ operationId, target: bulkTarget, action }));
        if (result.action === 'regenerate') return yield* Effect.fail(new Error('The Wiki bulk action answered another action'));
        changed += result.changed;
        if (!result.remaining) break;
      }
      return changed;
    }));
  }

  function markReviewed() {
    return runPromise(Effect.gen(function* () {
      setNotice(null);
      const bulkTarget = target;
      const outcome = yield* awaitPort(review.run(
        { action: 'mark_reviewed', target: bulkTarget },
        (operationId) => sendRounds(bulkTarget, { type: 'mark_reviewed' }, operationId),
      ));
      if (outcome.status === 'committed') {
        select(new Set());
        setNotice((yield* awaitPort(outcome.reloaded))
          ? { tone: 'success', text: localized('queue.reviewed', { count: number(outcome.value) }) }
          : { tone: 'error', text: selectMessage(messages, 'queue.reloadFailed') });
      } else if (outcome.status !== 'ignored') {
        setNotice({ tone: 'error', text: selectMessage(messages, 'queue.reviewFailed'), error: outcome.error });
      }
    }));
  }

  const hide = useModerationReasonAction({
    copy: {
      committed: selectMessage(messages, 'queue.hidden'),
      failed: selectMessage(messages, 'queue.hideFailed'),
      reloadFailed: selectMessage(messages, 'queue.reloadFailed'),
    },
    disabled: busy,
    onReadModelChanged: () => runPromise(Effect.gen(function* () {
      select(new Set());
      yield* awaitPort(onReadModelChanged?.());
    })),
    report: WIKI_BULK_ACTION_REPORT,
    request: (reason) => {
      const bulkTarget = target;
      return {
        intent: { action: 'hide', target: bulkTarget, reason },
        send: (operationId) => sendRounds(bulkTarget, { type: 'hide', reason }, operationId),
      };
    },
  });

  const workOptions = [
    { value: '', label: t('queue.allWorks') },
    ...view.works.map((work) => ({ value: work.packageRecordId, label: work.title })),
  ];
  const modelOptions = [
    { value: '', label: t('queue.anyModel') },
    ...view.models.map((model) => ({ value: model, label: model })),
  ];

  const pageState = (item: WikiQueueItem) => (
    <span className="c-admin-dot" data-tone={item.head === null ? 'none' : item.head.visibility === 'listed' ? 'ok' : 'none'}>
      {item.head === null ? t('packages.noPage') : t(`visibility.${item.head.visibility}`)}
    </span>
  );

  return (
    <div className="c-wiki-stack" data-table="compact">
      <WikiTabs counts={view.counts} current={query.queue} failedRuns={view.failedRuns} filter={filter} />
      <p className="c-admin-section-lead">{t(`queue.lead.${query.queue}`)}</p>
      <AdministrationNotice notice={notice ?? hide.notice} />

      <AdministrationToolbar>
        <AdministrationSearchField search={search} />
        <WikiChipFilter
          hrefFor={(value) => href({ packageRecordId: value === '' ? null : value })}
          label={t('queue.work')}
          options={workOptions}
          value={query.packageRecordId ?? ''}
        />
        <AdministrationFilter
          label={t('packages.kind')}
          options={[
            { value: 'all', label: t('packages.all'), href: href({ kind: 'all' }) },
            { value: 'character', label: t('kind.character'), href: href({ kind: 'character' }) },
            { value: 'lore', label: t('kind.lore'), href: href({ kind: 'lore' }) },
          ]}
          value={query.kind}
        />
        <WikiChipFilter
          hrefFor={(value) => href({ model: value === '' ? null : value })}
          label={t('queue.model')}
          options={modelOptions}
          value={query.model ?? ''}
        />
        <span className="c-admin-toolbar__count" role="status">
          {t('queue.total', { count: number(view.total) })}
        </span>
      </AdministrationToolbar>

      {selectionCount > 0 ? (
        <div aria-label={t('queue.selection')} className="c-admin-bulkbar" role="region">
          <span className="c-admin-bulkbar__count">
            {selected.all
              ? t('queue.allSelected', { count: number(view.total), queue: t(`wiki.queue.${query.queue}`) })
              : t('queue.selected', { count: number(selectionCount) })}
          </span>
          {!selected.all && pageChecked && view.total > pageIds.length ? (
            <button className="c-admin-bulkbar__link" onClick={() => select(selected.ids, true)} type="button">
              {t('queue.selectAll', { count: number(view.total), queue: t(`wiki.queue.${query.queue}`) })}
            </button>
          ) : null}
          <div className="c-admin-bulkbar__actions">
            <Button disabled={busy} onClick={() => { void markReviewed(); }} size="sm" type="button">
              <Check aria-hidden="true" />{review.pending ? t('queue.marking') : t('queue.markReviewed')}
            </Button>
            <Button
              disabled={busy || selectionCount > WIKI_REGENERATE_MAX_ENTRIES}
              onClick={() => setRegenerating(true)}
              size="sm"
              title={selectionCount > WIKI_REGENERATE_MAX_ENTRIES
                ? t('queue.regenerateTooMany', { count: number(WIKI_REGENERATE_MAX_ENTRIES) })
                : undefined}
              type="button"
              variant="outline"
            >
              <Sparkles aria-hidden="true" />{t('queue.regenerate')}
            </Button>
            <Button disabled={busy} onClick={() => hide.changeOpen(true)} size="sm" type="button" variant="outline">
              {t('queue.hide')}
            </Button>
            <Button onClick={() => select(new Set())} size="sm" type="button" variant="ghost">{t('queue.clear')}</Button>
          </div>
        </div>
      ) : null}

      {view.items.length === 0 ? (
        <AdministrationEmptyResults
          clearHref={filtered ? wikiAdministrationRoute({ queue: query.queue }) : null}
          description={t(filtered ? 'packages.noMatchesDescription' : `queue.empty.${query.queue}`)}
          title={t(filtered ? 'packages.noMatches' : 'queue.emptyTitle')}
        />
      ) : (
        <AdministrationList
          label={t(`wiki.queue.${query.queue}`)}
          rows={view.items.map((item) => (
            <AdministrationStackRow
              key={item.entryId}
              context={`${t(`kind.${item.kind}`)} · ${item.work.title}`}
              end={pageState(item)}
              href={wikiEntryAdministrationRoute(item.entryId)}
              title={entryTitle(item)}
              toneKey={item.entryId}
            />
          ))}
          table={(
            <table>
              <thead>
                <tr>
                  <th data-cell="select" scope="col">
                    <input
                      aria-label={t('queue.selectPage')}
                      checked={pageChecked || selected.all}
                      className="c-admin-check"
                      onChange={() => select(pageChecked || selected.all ? new Set() : new Set(pageIds))}
                      type="checkbox"
                    />
                  </th>
                  <th scope="col">{t('packages.entry')}</th>
                  <th scope="col">{t('packages.page')}</th>
                  <th scope="col">{t('packages.writtenBy')}</th>
                  <th scope="col">{t('packages.source')}</th>
                  <th aria-sort="descending" scope="col">{t('queue.written')}<span aria-hidden="true"> ↓</span></th>
                  <th data-cell="actions" scope="col"><span className="sr-only">{t('packages.actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {view.items.map((item) => {
                  const checked = selected.all || selected.ids.has(item.entryId);
                  const title = entryTitle(item);
                  return (
                    <tr key={item.entryId} aria-selected={checked}>
                      <td data-cell="select">
                        <input
                          aria-label={t('queue.selectEntry', { title })}
                          checked={checked}
                          className="c-admin-check"
                          onChange={() => {
                            const ids = new Set(selected.all ? pageIds : selected.ids);
                            if (ids.has(item.entryId)) ids.delete(item.entryId);
                            else ids.add(item.entryId);
                            select(ids);
                          }}
                          type="checkbox"
                        />
                      </td>
                      <td data-cell="primary">
                        <div className="c-admin-ident__text">
                          <NavigationLink className="c-admin-ident__title" href={wikiEntryAdministrationRoute(item.entryId)}>
                            {title}
                          </NavigationLink>
                          <span className="c-admin-ident__sub">
                            {t(`kind.${item.kind}`)} ·{' '}
                            <NavigationLink href={wikiPackageAdministrationRoute(item.work.packageRecordId)}>
                              {item.work.title}
                            </NavigationLink>
                          </span>
                        </div>
                      </td>
                      <td>{pageState(item)}</td>
                      <td>
                        {item.head === null ? '—' : item.head.contentAuthor === 'agent' ? (
                          <span className="c-admin-sender">
                            <Bot aria-hidden="true" />
                            <span className="c-admin-sender__name">{t('author.agent')}</span>
                            {item.head.model ? <span className="c-admin-sender__kind">{item.head.model}</span> : null}
                          </span>
                        ) : t('author.human')}
                      </td>
                      <td>
                        {item.head === null ? `v${item.work.version}` : item.head.sourceCurrent
                          ? `v${item.head.sourceVersion}`
                          : <span className="c-admin-table__warning">{t('queue.olderSource', { version: item.head.sourceVersion })}</span>}
                      </td>
                      <td>{item.head === null ? '—' : formatAdministrationDateTime(item.head.writtenAt, locale)}</td>
                      <td data-cell="actions">
                        <div className="c-admin-table__actions">
                          <Button asChild size="sm" variant="outline">
                            <NavigationLink
                              aria-label={t(item.head === null ? 'packages.writeEntry' : 'queue.reviewEntry', { title })}
                              href={wikiEntryAdministrationRoute(item.entryId)}
                            >
                              {item.head === null ? t('packages.write') : t('queue.review')}
                            </NavigationLink>
                          </Button>
                          <AdministrationRowMenu disabled={busy} label={t('queue.moreFor', { title })}>
                            <AdministrationRowMenuLink
                              href={wikiPackageAdministrationRoute(item.work.packageRecordId)}
                              icon={<FileText aria-hidden="true" />}
                            >
                              {t('queue.openWorkWiki')}
                            </AdministrationRowMenuLink>
                            <AdministrationRowMenuCopy label={t('queue.copyEntryId')} operation="copy_wiki_entry_id" value={item.entryId} />
                          </AdministrationRowMenu>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        />
      )}
      {pager}

      <ModerationReasonDialog
        confirmLabel={t('queue.hideConfirm')}
        confirmVariant="destructive"
        description={t('queue.hideDescription')}
        effects={[
          { icon: <EyeOff aria-hidden="true" />, text: t('queue.hideEffect') },
        ]}
        error={hide.error}
        errorDetails={hide.errorDetails}
        onOpenChange={hide.changeOpen}
        onSubmit={(event) => { void hide.submit(event); }}
        open={hide.open}
        pending={hide.pending}
        pendingLabel={t('queue.hiding')}
        reasonDescription={t('queue.hideReasonHint')}
        reasonId="wiki-hide-reason"
        reasonInvalid={hide.reasonInvalid}
        reasonLabel={t('queue.hideReason')}
        target={{
          title: selected.all
            ? t('queue.allSelected', { count: number(view.total), queue: t(`wiki.queue.${query.queue}`) })
            : t('queue.selected', { count: number(selectionCount) }),
          context: t('queue.hideTargetContext'),
          cover: { icon: <EyeOff aria-hidden="true" />, tone: 'ink' },
        }}
        title={t('queue.hideTitle', { count: number(selectionCount) })}
      />

      <WikiGenerateDialog
        contextPackageId={contextPackageId}
        initialScope={regenerating ? 'selected' : 'missing'}
        onOpenChange={(open) => {
          if (!open) setRegenerating(false);
          onGenerateOpenChange(open);
        }}
        onStarted={(pages) => {
          select(new Set());
          setNotice({ tone: 'success', text: localized('generate.started', { count: number(pages) }) });
          void onReadModelChanged?.();
        }}
        open={generateOpen || regenerating}
        selection={selectionCount === 0 || selectionCount > WIKI_REGENERATE_MAX_ENTRIES ? null : {
          target,
          count: selectionCount,
          names: selected.all ? null : checkedItems.map(entryTitle),
        }}
        works={view.works}
      />
    </div>
  );
}
