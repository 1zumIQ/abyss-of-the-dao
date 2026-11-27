'use client';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Button } from '@daoyuan/ui/button';
import { Dialog, DialogClose } from '@daoyuan/ui/dialog';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@daoyuan/ui/dropdown-menu';
import { presentWorkshopMutationFailure } from '@daoyuan/workshop-client/shell/client-http';
import {
  WorkshopModalContent,
  WorkshopModalDescription,
  WorkshopModalTitle,
  WorkshopOverlayBody,
  WorkshopOverlayFooter,
  WorkshopOverlayHeader,
} from '@daoyuan/workshop-client/shell/WorkshopOverlay';
import { ChevronDown } from 'lucide-react';
import { useEffect, useId, useState } from 'react';
import { v7 as uuidV7 } from 'uuid';

import type {
  WikiBulkResult,
  WikiBulkTarget,
  WikiGenerationView,
  WikiQueueView,
} from '@daoyuan/workshop-administration/domain';

import { AdministrationCoverMark } from '../administration-list';
import { useAdministrationMutation } from '../actions/administration-mutation';
import { requestWikiGeneration, sendWikiBulkAction } from './client';
import { messages } from './messages';
import { useWikiNumber } from './wiki-destination';
import './wiki.css';

type Work = WikiQueueView['works'][number];

/** The queue's checked rows, which the dialog offers to regenerate. */
export type WikiGenerateSelection = Readonly<{
  target: WikiBulkTarget;
  count: number;
  /** The checked rows' names, when the rows of one page are checked rather than a whole queue. */
  names: readonly string[] | null;
}>;

/** The names a selection's option shows: three, then how many more. */
const NAMES_SHOWN = 3;

type Scope = 'missing' | 'selected' | 'all';

type Kept = Readonly<{
  human: number;
  hidden: number;
  newer_source: number;
  unchanged_source: number;
  in_progress: number;
}>;

/** What a plan or a start came to, summed over its runs and works. */
type Plan = Readonly<{
  write: number;
  kept: Kept;
  lanes: number;
  runs: number;
  /** Why nothing can be generated now, when nothing can. */
  unavailable: string | null;
  /** Works of a selection that cannot be generated now. */
  unavailableWorks: readonly string[];
  overflow: boolean;
}>;

const NO_KEPT: Kept = { human: 0, hidden: 0, newer_source: 0, unchanged_source: 0, in_progress: 0 };

function addKept(left: Kept, right: Kept): Kept {
  return {
    human: left.human + right.human,
    hidden: left.hidden + right.hidden,
    newer_source: left.newer_source + right.newer_source,
    unchanged_source: left.unchanged_source + right.unchanged_source,
    in_progress: left.in_progress + right.in_progress,
  };
}

function workPlan(view: WikiGenerationView): Plan {
  if (view.status === 'unavailable') {
    return { write: 0, kept: NO_KEPT, lanes: 0, runs: 0, unavailable: view.reason, unavailableWorks: [], overflow: false };
  }
  return {
    write: view.runs.reduce((total, run) => total + run.entries, 0),
    kept: view.runs.reduce((total, run) => addKept(total, run.kept), NO_KEPT),
    lanes: view.runs.reduce((total, run) => total + run.lanes.length, 0),
    runs: view.runs.filter(({ runId }) => runId !== null).length,
    unavailable: null,
    unavailableWorks: [],
    overflow: false,
  };
}

function selectionPlan(result: Extract<WikiBulkResult, { action: 'regenerate' }>): Plan {
  const ready = result.works.filter(({ status }) => status === 'ready');
  const unavailable = result.works.filter(({ status }) => status !== 'ready');
  return {
    write: ready.reduce((total, work) => total + work.entries, 0),
    kept: ready.reduce((total, work) => addKept(total, work.kept), NO_KEPT),
    lanes: ready.reduce((total, work) => total + work.lanes, 0),
    runs: ready.reduce((total, work) => total + work.runIds.length, 0),
    unavailable: ready.length === 0 && unavailable.length > 0 ? unavailable[0]!.reason ?? 'not_found' : null,
    unavailableWorks: ready.length === 0 ? [] : unavailable.map(({ title }) => title),
    overflow: result.overflow,
  };
}

type PlanState =
  | Readonly<{ status: 'planning' }>
  | Readonly<{ status: 'ready'; plan: Plan }>
  | Readonly<{ status: 'failed'; error: unknown }>;

/**
 * Generates Wiki pages in two steps: the dialog plans first, without writing, and shows what will
 * be written, what is skipped and why, and how many lanes run; confirming starts the runs. The work
 * is the one the page is about (its filter, or the work of the checked rows); without one, its card
 * opens the list of works. A work's scope is its missing and outdated pages, or every entry the
 * rules allow, which prepares proposals for review; checked rows form another review scope.
 */
export function WikiGenerateDialog({
  contextPackageId,
  initialScope,
  onOpenChange,
  onStarted,
  open,
  selection,
  works,
}: Readonly<{
  /** The work the page is about, which the dialog writes for; null offers every work. */
  contextPackageId: string | null;
  /** Regenerate… opens on the checked rows, Generate pages… on the work's missing pages. */
  initialScope: 'selected' | 'missing';
  onOpenChange: (open: boolean) => void;
  /** Called with how many pages the started runs write. */
  onStarted: (pages: number) => void;
  open: boolean;
  selection: WikiGenerateSelection | null;
  /** The works pages can be written for; null while they load. */
  works: readonly Work[] | null;
}>) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const number = useWikiNumber();
  const workLabelId = useId();
  const [chosen, setChosen] = useState<string | null>(null);
  const [scope, setScope] = useState<Scope>(initialScope === 'selected' && selection ? 'selected' : 'missing');
  const [planState, setPlanState] = useState<PlanState>({ status: 'planning' });
  const generation = useAdministrationMutation();
  const starting = generation.pending;
  const [startError, setStartError] = useState<unknown>(null);
  const packageId = chosen ?? contextPackageId ?? works?.[0]?.packageId ?? null;
  const work = works?.find((candidate) => candidate.packageId === packageId) ?? null;
  const workFixed = contextPackageId !== null || (works !== null && works.length <= 1);

  const [opened, setOpened] = useState(open);
  if (open !== opened) {
    setOpened(open);
    if (open) {
      setChosen(null);
      setScope(initialScope === 'selected' && selection ? 'selected' : 'missing');
      setStartError(null);
    }
  }
  // A selection cleared behind the dialog leaves the work's own scopes.
  if (scope === 'selected' && !selection && !starting) setScope('missing');

  async function run(operationId?: string): Promise<Plan> {
    const apply = operationId !== undefined;
    if (scope === 'selected' && selection) {
      const result = await sendWikiBulkAction({
        operationId: operationId ?? uuidV7(),
        target: selection.target,
        action: { type: 'regenerate', apply },
      });
      if (result.action !== 'regenerate') throw new Error('The Wiki regeneration answered another action');
      return selectionPlan(result);
    }
    if (packageId === null) throw new Error('No work is chosen');
    return workPlan(await requestWikiGeneration({ packageId, apply, ...(scope === 'all' ? { rewrite: true } : {}) }, operationId));
  }

  useEffect(() => {
    if (!open || (scope !== 'selected' && packageId === null)) return undefined;
    let current = true;
    setPlanState({ status: 'planning' });
    run().then(
      (plan) => { if (current) setPlanState({ status: 'ready', plan }); },
      (error: unknown) => { if (current) setPlanState({ status: 'failed', error }); },
    );
    return () => { current = false; };
    // The plan follows the open state and the choice; `run` reads only those.
  }, [open, scope, packageId]);

  async function confirm(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (starting || planState.status !== 'ready' || planState.plan.write === 0) return;
    setStartError(null);
    const intent = scope === 'selected' ? selection?.target : { packageId, scope };
    const outcome = await generation.run(intent, run);
    if (outcome.status === 'committed') {
      onStarted(outcome.value.write);
      onOpenChange(false);
    } else if (outcome.status !== 'ignored') {
      setStartError(outcome.error);
    }
  }

  const plan = planState.status === 'ready' ? planState.plan : null;
  const selectionHint = (names: readonly string[] | null) => {
    if (names === null || names.length === 0) return t('generate.scopeSelectedHint');
    const shown = names.slice(0, NAMES_SHOWN).join(locale === 'zh' ? '、' : ', ');
    return names.length <= NAMES_SHOWN
      ? shown
      : t('generate.scopeSelectedMore', { names: shown, count: number(names.length - NAMES_SHOWN) });
  };
  const scopes: readonly Readonly<{ value: Scope; label: string; hint: string }>[] = [
    {
      value: 'missing',
      label: t('generate.scopeMissing'),
      hint: work === null
        ? ''
        : t('generate.scopeMissingHint', { missing: number(work.missing), outdated: number(work.outdated) }),
    },
    ...(selection ? [{
      value: 'selected' as const,
      label: t('generate.scopeSelected', { count: number(selection.count) }),
      hint: selectionHint(selection.names),
    }] : []),
    { value: 'all', label: t('generate.scopeAll'), hint: t('generate.scopeAllHint') },
  ];
  const skippedParts = plan === null ? [] : [
    plan.kept.human > 0 ? t('generate.skippedHuman', { count: number(plan.kept.human) }) : null,
    plan.kept.hidden > 0 ? t('generate.skippedHidden', { count: number(plan.kept.hidden) }) : null,
    plan.kept.newer_source > 0
      ? t(plan.kept.newer_source === 1 ? 'generate.skippedNewer' : 'generate.skippedNewerMany', {
        count: number(plan.kept.newer_source),
      })
      : null,
    plan.kept.unchanged_source > 0
      ? t('generate.skippedUnchanged', { count: number(plan.kept.unchanged_source) })
      : null,
    plan.kept.in_progress > 0
      ? t('generate.skippedInProgress', { count: number(plan.kept.in_progress) })
      : null,
  ].filter((part): part is string => part !== null);
  const skipped = plan === null
    ? 0
    : plan.kept.human + plan.kept.hidden + plan.kept.newer_source + plan.kept.unchanged_source + plan.kept.in_progress;

  const workIdentity = work === null ? null : (
    <div className="c-admin-ident">
      <AdministrationCoverMark cover={{ toneKey: work.packageRecordId }} title={work.title} />
      <div className="c-admin-ident__text">
        <span className="c-admin-ident__title">{work.title}</span>
        <span className="c-admin-ident__sub">
          {work.publisherDisplayName === null
            ? t('generate.workContext', { version: work.version, count: number(work.entries) })
            : t('generate.workContextBy', {
              publisher: work.publisherDisplayName,
              version: work.version,
              count: number(work.entries),
            })}
        </span>
      </div>
    </div>
  );

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!starting) onOpenChange(next); }}>
      <WorkshopModalContent
        className="c-wiki-generate-dialog"
        overlayClassName="c-wiki-generate-backdrop"
        showCloseButton={false}
      >
        <WorkshopOverlayHeader>
          <WorkshopModalTitle>{t('generate.title')}</WorkshopModalTitle>
          <WorkshopModalDescription>{t('generate.lead')}</WorkshopModalDescription>
        </WorkshopOverlayHeader>
        <form aria-busy={starting || planState.status === 'planning' || undefined} className="c-admin-dialog__form" onSubmit={(event) => { void confirm(event); }}>
          <WorkshopOverlayBody className="c-wiki-generate">
            {scope === 'selected' && !workFixed ? null : (
              <div className="c-wiki-generate__field">
                <span id={workLabelId}>{t('generate.work')}</span>
                {works === null ? (
                  <p className="c-wiki-generate__note" role="status">{t('generate.planning')}</p>
                ) : works.length === 0 ? (
                  <p className="c-wiki-generate__note">{t('generate.noWorks')}</p>
                ) : workFixed ? (
                  <div aria-labelledby={workLabelId} className="c-wiki-generate__work" role="group">{workIdentity}</div>
                ) : (
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <button
                        aria-describedby={workLabelId}
                        aria-label={t('generate.chooseWork')}
                        className="c-wiki-generate__work"
                        disabled={starting}
                        type="button"
                      >
                        {workIdentity}
                        <ChevronDown aria-hidden="true" />
                      </button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="c-admin-menu" collisionPadding={12} data-scroll="true">
                      <DropdownMenuRadioGroup onValueChange={setChosen} value={packageId ?? ''}>
                        {works.map((candidate) => (
                          <DropdownMenuRadioItem key={candidate.packageId} value={candidate.packageId}>
                            {candidate.title}
                          </DropdownMenuRadioItem>
                        ))}
                      </DropdownMenuRadioGroup>
                    </DropdownMenuContent>
                  </DropdownMenu>
                )}
              </div>
            )}
            <fieldset className="c-wiki-generate__scopes" disabled={starting}>
              <legend>{t('generate.entries')}</legend>
              {scopes.map((option) => (
                <label key={option.value} className="c-wiki-generate__option" data-checked={scope === option.value}>
                  <input
                    checked={scope === option.value}
                    name="wiki-generate-scope"
                    onChange={() => setScope(option.value)}
                    type="radio"
                    value={option.value}
                  />
                  <span>
                    <strong>{option.label}</strong>
                    <span>{option.hint}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <div aria-live="polite" className="c-wiki-generate__plan">
              {planState.status === 'planning' ? (
                <p className="c-wiki-generate__note" role="status">{t('generate.planning')}</p>
              ) : planState.status === 'failed' ? (
                <p className="c-feedback-text" data-tone="error">
                  {presentWorkshopMutationFailure(planState.error, t('generate.planFailed'), locale)}
                </p>
              ) : plan?.overflow ? (
                <p className="c-feedback-text" data-tone="error">{t('generate.overflow')}</p>
              ) : plan?.unavailable ? (
                <p className="c-feedback-text" data-tone="error">{t(`generate.unavailable.${unavailableKey(plan.unavailable)}`)}</p>
              ) : plan ? (
                <>
                  <dl className="c-wiki-generate__totals">
                    <div><dt>{t('generate.willWrite')}</dt><dd>{number(plan.write)}</dd></div>
                    <div><dt>{t('generate.skipped')}</dt><dd>{number(skipped)}</dd></div>
                    <div><dt>{t('generate.lanes')}</dt><dd>{number(plan.lanes)}</dd></div>
                  </dl>
                  <ul className="c-wiki-generate__notes">
                    {skippedParts.length > 0 ? <li>{t('generate.skippedBecause', { reasons: skippedParts.join(' · ') })}</li> : null}
                    {plan.unavailableWorks.length > 0 ? (
                      <li>{t('generate.someUnavailable', { works: plan.unavailableWorks.join(', ') })}</li>
                    ) : null}
                    <li>{plan.write === 0 ? t('generate.nothing') : t(scope === 'missing' ? 'generate.follow' : 'generate.followReview')}</li>
                  </ul>
                </>
              ) : null}
            </div>
            {startError ? (
              <p aria-live="polite" className="c-feedback-text" data-tone="error">
                {presentWorkshopMutationFailure(startError, t('generate.startFailed'), locale)}
              </p>
            ) : null}
          </WorkshopOverlayBody>
          <WorkshopOverlayFooter>
            <DialogClose asChild>
              <Button disabled={starting} type="button" variant="outline">{t('generate.cancel')}</Button>
            </DialogClose>
            <Button disabled={starting || plan === null || plan.write === 0 || plan.overflow} type="submit">
              {starting
                ? t('generate.starting')
                : t('generate.confirm', { count: number(plan?.write ?? 0) })}
            </Button>
          </WorkshopOverlayFooter>
        </form>
      </WorkshopModalContent>
    </Dialog>
  );
}

const UNAVAILABLE = new Set(['disabled', 'unconfigured', 'settings_invalid', 'credential_missing', 'sdk_unavailable'] as const);

function unavailableKey(reason: string): 'disabled' | 'unconfigured' | 'settings_invalid' | 'credential_missing' | 'sdk_unavailable' | 'not_found' {
  return UNAVAILABLE.has(reason as never) ? reason as 'disabled' : 'not_found';
}
