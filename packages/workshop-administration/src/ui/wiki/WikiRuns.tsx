'use client';
import { selectMessage, translateDiagnosticCode } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import type { MobileShellSearchRegistration } from '@daoyuan/ui/mobile-shell';
import { ListRowMenu, ListRowMenuCopy } from '@daoyuan/ui/list-controls';
import { refreshWorkshopProjection } from '@daoyuan/workshop-client/shell/client-http';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { ChevronRight, FileText } from 'lucide-react';
import { useEffect, useState, type ReactNode } from 'react';

import type {
  WikiRunDetailView,
  WikiRunView,
  WikiRunsQuery,
  WikiRunsView,
} from '@daoyuan/workshop-administration/domain';
import {
  wikiEntryAdministrationRoute,
  wikiPackageAdministrationRoute,
  wikiRunsAdministrationRoute,
} from '@daoyuan/workshop-administration/routes';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort } from '@daoyuan/effect-kit/ports';

import { AdministrationNotice, reloadedAdministrationNotice, type AdministrationNoticeState } from '../actions/administration-notice';
import { useAdministrationMutation } from '../actions/administration-mutation';
import {
  AdministrationCoverMark,
  AdministrationEmptyResults,
  AdministrationFilter,
  AdministrationList,
  AdministrationRowMenuLink,
  AdministrationSearchField,
  AdministrationStackRow,
  AdministrationToolbar,
} from '../administration-list';
import { formatAdministrationDateTime } from '../format';
import {
  retryWikiRun,
  selectWikiEntryRevision,
  useWikiRun,
  WIKI_ENTRY_REVISION_REPORT,
  WIKI_RUN_RETRY_REPORT,
} from './client';
import { messages } from './messages';
import { useWikiNumber, useWikiReason, WikiChipFilter, WikiTabs } from './wiki-destination';
import './wiki.css';

const STATUS_TONES = Object.freeze({
  running: 'gold',
  succeeded: 'ok',
  partial: 'warning',
  failed: 'error',
} as const);

type OutcomeView = 'failed' | 'skipped' | 'written' | 'proposed';

function outcomeView(outcome: WikiRunDetailView['entries'][number]['outcome']): OutcomeView | 'pending' {
  if (outcome === 'selected') return 'written';
  if (outcome === 'proposed') return 'proposed';
  if (outcome === 'skipped' || outcome === 'superseded') return 'skipped';
  if (outcome === 'pending') return 'pending';
  return 'failed';
}

/** Who or what started a run: the operator, or the Registry event an automatic run followed. */
function useRunTrigger(): (run: WikiRunView) => Readonly<{ name: string; kind: string }> {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  return (run) => {
    if (run.trigger.type === 'manual') {
      return {
        name: t(run.trigger.retryOfRunId === null ? 'runs.trigger.manual' : 'runs.trigger.retry'),
        kind: run.trigger.actor === null ? t('runs.unknownActor') : run.trigger.actor.displayName,
      };
    }
    return {
      name: translateDiagnosticCode(messages, locale, `runs.event.${run.trigger.event}`, 'runs.event.other'),
      kind: t('runs.automatic'),
    };
  };
}

/** One run's entries by outcome, read when the run is opened. */
function RunOutcomes({ run, actionsDisabled, onReadModelChanged }: Readonly<{
  run: WikiRunView;
  actionsDisabled: boolean;
  onReadModelChanged?: () => void | Promise<unknown>;
}>) {
  const t = useTranslations(messages);
  const number = useWikiNumber();
  const reasonText = useWikiReason();
  /** How long a run took: minutes and seconds, as a run's summary says it. */
  const runDuration = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    const rest = seconds % 60;
    if (minutes === 0) return t('runs.durationSeconds', { seconds: number(rest) });
    return rest === 0
      ? t('runs.durationMinutes', { minutes: number(minutes) })
      : t('runs.durationMinutesSeconds', { minutes: number(minutes), seconds: number(rest) });
  };
  const state = useWikiRun(run.runId);
  const [view, setView] = useState<OutcomeView | null>(null);
  const [notice, setNotice] = useState<AdministrationNoticeState | null>(null);
  const accept = useAdministrationMutation(() => runPromise(Effect.gen(function* () {
    yield* awaitPort(state.mutate());
    yield* awaitPort(onReadModelChanged?.());
  })));
  function acceptSummary(entryId: string, base: string | null) {
    return runPromise(Effect.gen(function* () {
      setNotice(null);
      const result = yield* awaitPort(accept.run({ runId: run.runId, entryId, base }, (operationId) => selectWikiEntryRevision(entryId, {
        operationId, base, action: { type: 'accept_generated_summary', runId: run.runId },
      })));
      if (result.status === 'committed') {
        const started = result.value.publication === 'started';
        setNotice(reloadedAdministrationNotice(yield* awaitPort(result.reloaded), {
          tone: started ? 'success' : 'error',
          text: selectMessage(messages, started ? 'runs.proposalAccepted' : 'runs.proposalPublicationPending'),
        }, { reloadFailed: selectMessage(messages, 'queue.reloadFailed'), report: WIKI_ENTRY_REVISION_REPORT }));
      } else if (result.status !== 'ignored') {
        setNotice({ tone: 'error', text: selectMessage(messages, 'runs.proposalAcceptFailed'), error: result.error });
      }
    }));
  }
  const listedRunning = run.status === 'running';
  const settled = state.data !== undefined && state.data.run.status !== 'running';
  useEffect(() => {
    // The run finished while the list still shows it running: the list's row carries the status,
    // the counts and Retry failed, so it reloads.
    if (listedRunning && settled) void refreshWorkshopProjection(onReadModelChanged);
  }, [listedRunning, settled]);
  if (state.error && state.data === undefined) {
    return <p className="c-feedback-text" data-tone="error" role="alert">{t('runs.outcomesFailed')}</p>;
  }
  if (state.data === undefined) return <p className="c-wiki-runs__summary" role="status">{t('runs.outcomesLoading')}</p>;
  const entries = state.data.entries;
  const counts = { failed: 0, skipped: 0, written: 0, proposed: 0 };
  for (const entry of entries) {
    const shown = outcomeView(entry.outcome);
    if (shown !== 'pending') counts[shown] += 1;
  }
  const shown = view ?? (counts.proposed > 0 ? 'proposed' : counts.failed > 0 ? 'failed' : counts.written > 0 ? 'written' : 'skipped');
  const observed = state.data.run;
  const duration = observed.finishedAt === null
    ? null
    : runDuration(Math.max(1, Math.round((Date.parse(observed.finishedAt) - Date.parse(observed.startedAt)) / 1000)));
  const rows = entries.filter((entry) => outcomeView(entry.outcome) === shown);
  return (
    <>
      <AdministrationNotice notice={notice} />
      <div className="c-wiki-runs__summary">
        <span>
          {t('runs.summary', { planned: number(observed.planned), written: number(observed.written), failed: number(observed.failed) })}
          {duration === null ? '' : ` · ${t('runs.duration', { duration })}`}
        </span>
        {counts.failed > 0 && observed.model !== null ? (
          <span>{t('runs.model', { model: observed.model })}</span>
        ) : null}
        <div aria-label={t('runs.outcome')} className="c-segmented" role="group">
          {(['failed', 'skipped', 'written', 'proposed'] as const).filter((option) => option !== 'proposed' || counts.proposed > 0).map((option) => (
            <button
              key={option}
              aria-pressed={shown === option}
              className="c-segmented__item"
              onClick={() => setView(option)}
              type="button"
            >
              {t(`runs.outcomes.${option}`, { count: number(counts[option]) })}
            </button>
          ))}
        </div>
      </div>
      {rows.length === 0 ? (
        <p className="c-wiki-runs__summary">{t('runs.noOutcomes')}</p>
      ) : (
        <ul className="c-wiki-runs__outcomes">
          {rows.map((entry) => {
            const name = entry.name ?? entry.entryId;
            const proposal = entry.proposal;
            const tone = shown === 'failed' ? 'error' : shown === 'written' ? 'ok' : 'none';
            return (
              <li key={entry.entryId}>
                <span>
                  {name}
                  {entry.kind === null ? null : <small> · {t(`kind.${entry.kind}`)}</small>}
                </span>
                <span className="c-admin-dot" data-tone={tone}>
                  {/* A refusal is a failure of the run; its reason says the checks refused the page. */}
                  {t(`runs.outcomeState.${entry.outcome === 'refused' ? 'failed' : entry.outcome}`)}
                </span>
                <span className="c-wiki-runs__reason">
                  {entry.problems ?? reasonText(entry.reason) ?? ''}
                </span>
                <Button asChild size="sm" variant="ghost">
                  <NavigationLink
                    aria-label={t('runs.openEntryNamed', { name })}
                    href={wikiEntryAdministrationRoute(entry.entryId)}
                  >
                    {t('runs.openEntry')}
                  </NavigationLink>
                </Button>
                {proposal === undefined ? null : (
                  <div className="c-wiki-runs__proposal">
                    <dl>
                      <dt>{t('runs.currentSummary')}</dt>
                      <dd>{proposal.currentSummary || t('runs.noCurrentSummary')}</dd>
                      <dt>{t('runs.generatedSummary')}</dt>
                      <dd>{proposal.summary}</dd>
                    </dl>
                    {proposal.applied ? <p>{t('runs.proposalAccepted')}</p> : (
                      <Button
                        disabled={actionsDisabled || accept.pending}
                        onClick={() => { void acceptSummary(entry.entryId, proposal.base); }}
                        size="sm"
                        type="button"
                      >
                        {t('runs.confirmSummary')}
                      </Button>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </>
  );
}

/**
 * Generation runs, newest first: one row per run with what started it, its written, skipped and
 * failed counts and its status. A row opens in place to its entries' outcomes, and a finished run
 * with failures offers Retry failed.
 */
export function WikiRuns({
  actionsDisabled = false,
  generationNotice = null,
  onReadModelChanged,
  pager,
  query,
  search,
  view,
}: Readonly<{
  actionsDisabled?: boolean;
  /** What the page head's Generate pages… started. */
  generationNotice?: AdministrationNoticeState | null;
  onReadModelChanged?: () => void | Promise<unknown>;
  pager: ReactNode;
  query: WikiRunsQuery;
  search: MobileShellSearchRegistration;
  view: WikiRunsView;
}>) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const number = useWikiNumber();
  const trigger = useRunTrigger();
  const [open, setOpen] = useState<string | null>(null);
  const [notice, setNotice] = useState<AdministrationNoticeState | null>(null);
  const retry = useAdministrationMutation(onReadModelChanged);
  const busy = actionsDisabled || retry.pending;
  const filtered = query.search !== '' || query.status !== 'all' || query.startedBy !== 'anyone';
  const href = (next: Partial<WikiRunsQuery>) => wikiRunsAdministrationRoute({ ...query, cursor: null, ...next });

  function retryFailed(run: WikiRunView) {
    return runPromise(Effect.gen(function* () {
      setNotice(null);
      const outcome = yield* awaitPort(retry.run({ retry: run.runId }, (operationId) => retryWikiRun(run.runId, operationId)));
      if (outcome.status === 'committed') {
        const started = outcome.value.status === 'ready'
          ? outcome.value.runs.reduce((total, planned) => total + planned.entries, 0)
          : 0;
        const reloaded = yield* awaitPort(outcome.reloaded);
        setNotice(outcome.value.status !== 'ready'
          ? { tone: 'error', text: selectMessage(messages, 'runs.retryUnavailable') }
          : reloadedAdministrationNotice(reloaded, {
            tone: 'success',
            text: selectMessage(messages, started === 1 ? 'runs.retriedOne' : 'runs.retried', { count: String(started) }),
          }, { reloadFailed: selectMessage(messages, 'queue.reloadFailed'), report: WIKI_RUN_RETRY_REPORT }));
      } else if (outcome.status !== 'ignored') {
        setNotice({ tone: 'error', text: selectMessage(messages, 'runs.retryFailed'), error: outcome.error });
      }
    }));
  }

  const status = (run: WikiRunView) => (
    <span className="c-admin-dot" data-tone={STATUS_TONES[run.status]}>{t(`runs.status.${run.status}`)}</span>
  );
  const context = (run: WikiRunView) => [
    `v${run.work.version}`,
    t(run.lanes === 1 ? 'runs.lane' : 'runs.lanes', { count: number(run.lanes) }),
    ...(run.rewrite ? [t('runs.rewrite')] : []),
    ...(run.fallback ? [t('runs.fallback')] : []),
  ].join(' · ');

  return (
    <div className="c-wiki-stack" data-search-hint="false">
      <WikiTabs
        counts={view.counts}
        current="runs"
        failedRuns={view.failedRuns}
        filter={{ search: '', packageRecordId: null, kind: 'all', model: null }}
      />
      <p className="c-admin-section-lead">{t('runs.lead')}</p>
      <AdministrationNotice notice={notice ?? generationNotice} />
      <AdministrationToolbar>
        <AdministrationSearchField search={search} />
        <AdministrationFilter
          label={t('runs.statusFilter')}
          options={[
            { value: 'all', label: t('packages.all'), href: href({ status: 'all' }) },
            { value: 'running', label: t('runs.status.running'), href: href({ status: 'running' }) },
            { value: 'failures', label: t('runs.withFailures'), href: href({ status: 'failures' }) },
          ]}
          value={query.status}
        />
        <WikiChipFilter
          hrefFor={(startedBy) => href({ startedBy })}
          label={t('runs.startedBy')}
          options={[
            { value: 'anyone', label: t('runs.startedBy.anyone') },
            { value: 'automatic', label: t('runs.automatic') },
            { value: 'manual', label: t('runs.trigger.manual') },
          ]}
          value={query.startedBy}
        />
        <span className="c-admin-toolbar__count" role="status">{t(view.total === 1 ? 'runs.totalOne' : 'runs.total', { count: number(view.total) })}</span>
      </AdministrationToolbar>

      {view.items.length === 0 ? (
        <AdministrationEmptyResults
          clearHref={filtered ? wikiRunsAdministrationRoute() : null}
          description={t(filtered ? 'runs.noMatchesDescription' : 'runs.emptyDescription')}
          title={t(filtered ? 'runs.noMatches' : 'runs.empty')}
        />
      ) : (
        <AdministrationList
          label={t('wiki.queue.runs')}
          rows={view.items.map((run) => (
            <AdministrationStackRow
              key={run.runId}
              context={`${context(run)} · ${t('runs.counts', {
                written: number(run.written), skipped: number(run.skipped), failed: number(run.failed),
              })}`}
              end={status(run)}
              href={wikiPackageAdministrationRoute(run.work.packageRecordId)}
              title={run.work.title}
              toneKey={run.work.packageRecordId}
            />
          ))}
          table={(
            <table>
              <thead>
                <tr>
                  <th data-cell="select" scope="col"><span className="sr-only">{t('runs.expand')}</span></th>
                  <th scope="col">{t('runs.run')}</th>
                  <th scope="col">{t('runs.startedBy')}</th>
                  <th aria-sort="descending" scope="col">{t('runs.started')}<span aria-hidden="true"> ↓</span></th>
                  <th scope="col">{t('runs.countsHeading')}</th>
                  <th scope="col">{t('runs.statusHeading')}</th>
                  <th data-cell="actions" scope="col"><span className="sr-only">{t('packages.actions')}</span></th>
                </tr>
              </thead>
              <tbody>
                {view.items.flatMap((run) => {
                  const expanded = open === run.runId;
                  const name = `${run.work.title} v${run.work.version}`;
                  const by = trigger(run);
                  const rows = [
                    <tr key={run.runId}>
                      <td data-cell="select">
                        <button
                          aria-expanded={expanded}
                          aria-label={t(expanded ? 'runs.collapse' : 'runs.expandRun', { name })}
                          className="c-wiki-runs__expand"
                          onClick={() => setOpen(expanded ? null : run.runId)}
                          type="button"
                        >
                          <ChevronRight aria-hidden="true" />
                        </button>
                      </td>
                      <td data-cell="primary">
                        <div className="c-admin-ident">
                          <AdministrationCoverMark cover={{ toneKey: run.work.packageRecordId }} title={run.work.title} />
                          <div className="c-admin-ident__text">
                            <NavigationLink
                              className="c-admin-ident__title"
                              href={wikiPackageAdministrationRoute(run.work.packageRecordId)}
                            >
                              {run.work.title}
                            </NavigationLink>
                            <span className="c-admin-ident__sub">{context(run)}</span>
                          </div>
                        </div>
                      </td>
                      <td>
                        <span className="c-admin-sender">
                          <span className="c-admin-sender__name">{by.name}</span>
                          <span className="c-admin-sender__kind">{by.kind}</span>
                        </span>
                      </td>
                      <td>{formatAdministrationDateTime(run.startedAt, locale)}</td>
                      <td>
                        <span
                          aria-label={t('runs.counts', {
                            written: number(run.written), skipped: number(run.skipped), failed: number(run.failed),
                          })}
                          className="c-admin-counts"
                          role="img"
                        >
                          <span data-tone="ok">{number(run.written)}</span>
                          <span data-tone="skip">{number(run.skipped)}</span>
                          <span data-tone={run.failed > 0 ? 'fail' : 'skip'}>{number(run.failed)}</span>
                        </span>
                      </td>
                      <td>{status(run)}</td>
                      <td data-cell="actions">
                        <div className="c-admin-table__actions">
                          {run.failed > 0 && run.status !== 'running' ? (
                            <Button
                              aria-label={t('runs.retryNamed', { name })}
                              disabled={busy}
                              onClick={() => { void retryFailed(run); }}
                              size="sm"
                              type="button"
                              variant="outline"
                            >
                              {t('runs.retry')}
                            </Button>
                          ) : null}
                          <ListRowMenu disabled={busy} label={t('runs.moreFor', { name })}>
                            <AdministrationRowMenuLink
                              href={wikiPackageAdministrationRoute(run.work.packageRecordId)}
                              icon={<FileText aria-hidden="true" />}
                            >
                              {t('queue.openWorkWiki')}
                            </AdministrationRowMenuLink>
                            <ListRowMenuCopy label={t('runs.copyRunId')} operation="copy_wiki_run_id" value={run.runId} />
                          </ListRowMenu>
                        </div>
                      </td>
                    </tr>,
                  ];
                  if (expanded) {
                    rows.push(
                      <tr key={`${run.runId}-detail`} className="c-wiki-runs__detail">
                        <td colSpan={7}><RunOutcomes run={run} actionsDisabled={busy} onReadModelChanged={onReadModelChanged} /></td>
                      </tr>,
                    );
                  }
                  return rows;
                })}
              </tbody>
            </table>
          )}
        />
      )}
      {pager}
    </div>
  );
}
