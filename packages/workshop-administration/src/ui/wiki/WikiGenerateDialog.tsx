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

import {
  WIKI_REGENERATE_MAX_ENTRIES,
  wikiGenerationTotals,
  type WikiBulkResult,
  type WikiBulkTarget,
  type WikiGenerationView,
  type WikiQueueView,
} from '@daoyuan/workshop-administration/domain';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { awaitPort, portStep } from '@daoyuan/effect-kit/ports';

import { AdministrationCoverMark } from '../administration-list';
import { useAdministrationMutation } from '../actions/administration-mutation';
import { requestWikiGeneration, sendWikiBulkAction } from './client';
import { messages } from './messages';
import { useWikiNumber } from './wiki-destination';
import './wiki.css';

type Work = WikiQueueView['works'][number];

/** The queue's checked rows, which the dialog offers to regenerate. */
type WikiGenerateSelection = Readonly<{
  target: WikiBulkTarget;
  count: number;
  /** The checked rows' names, when the rows of one page are checked rather than a whole queue. */
  names: readonly string[] | null;
}>;

/** The names a selection's option shows: three, then how many more. */
const NAMES_SHOWN = 3;

type Scope = 'missing' | 'selected' | 'all';

type Plan = ReturnType<typeof wikiGenerationTotals> & Readonly<{
  unavailable: Extract<WikiGenerationView, { status: 'unavailable' }>['reason'] | 'not_found' | null;
  /** Works of a selection that cannot be generated now. */
  unavailableWorks: readonly string[];
  overflow: boolean;
}>;

function workPlan(view: WikiGenerationView): Plan {
  return {
    ...wikiGenerationTotals(view.status === 'ready' ? view.runs : []),
    unavailable: view.status === 'unavailable' ? view.reason : null,
    unavailableWorks: [],
    overflow: false,
  };
}

function selectionPlan(result: Extract<WikiBulkResult, { action: 'regenerate' }>): Plan {
  const ready = result.works.filter(({ status }) => status === 'ready');
  const unavailable = result.works.filter(({ status }) => status !== 'ready');
  return {
    ...wikiGenerationTotals(ready),
    unavailable: ready.length === 0 && unavailable.length > 0 ? unavailable[0]!.reason ?? 'not_found' : null,
    unavailableWorks: ready.length === 0 ? [] : unavailable.map(({ title }) => title),
    overflow: result.overflow,
  };
}

/** What the dialog plans and starts: the checked rows' exact target, or a work's scope. */
type GenerationRequest =
  | Readonly<{ scope: 'selected'; target: WikiBulkTarget }>
  | Readonly<{ scope: 'missing' | 'all'; packageId: string }>;

/** A ready plan holds the request it was made for, which Confirm starts. */
type PlanState =
  | Readonly<{ status: 'planning' }>
  | Readonly<{ status: 'ready'; plan: Plan; request: GenerationRequest }>
  | Readonly<{ status: 'failed'; error: unknown }>;

/** Plans a request without writing or, with an operation ID, starts it. */
function sendGeneration(request: GenerationRequest, operationId?: string): Promise<Plan> {
  return runPromise(Effect.gen(function* () {
    const apply = operationId !== undefined;
    if (request.scope === 'selected') {
      const result = yield* awaitPort(sendWikiBulkAction({
        operationId: operationId ?? uuidV7(),
        target: request.target,
        action: { type: 'regenerate', apply },
      }));
      if (result.action !== 'regenerate') return yield* Effect.fail(new Error('The Wiki regeneration answered another action'));
      return selectionPlan(result);
    }
    return workPlan((yield* awaitPort(requestWikiGeneration(
      { packageId: request.packageId, apply, ...(request.scope === 'all' ? { rewrite: true } : {}) },
      operationId,
    ))));
  }));
}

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

  const request: GenerationRequest | null = scope === 'selected'
    ? (selection ? { scope, target: selection.target } : null)
    : (packageId === null ? null : { scope, packageId });
  // A queue refresh behind the dialog can change the checked rows' entries or revisions.
  const requestKey = request === null ? null : JSON.stringify(request);

  useEffect(() => {
    if (!open || request === null) return undefined;
    let current = true;
    setPlanState({ status: 'planning' });
    void runPromise(Effect.match(portStep(() => sendGeneration(request)), {
      onSuccess: (plan) => { if (current) setPlanState({ status: 'ready', plan, request }); },
      onFailure: (error) => { if (current) setPlanState({ status: 'failed', error }); },
    }));
    return () => { current = false; };
    // The plan follows the open state and the exact request, so a changed target plans again and
    // Confirm waits for the new plan.
  }, [open, requestKey]);

  function confirm(event: React.FormEvent<HTMLFormElement>) {
    return runPromise(Effect.gen(function* () {
      event.preventDefault();
      if (starting || planState.status !== 'ready' || planState.plan.entries === 0) return;
      setStartError(null);
      // Confirm starts the request the shown plan was made for, never a newer one it has not planned.
      const planned = planState.request;
      const outcome = yield* awaitPort(generation.run(planned, (operationId) => sendGeneration(planned, operationId)));
      if (outcome.status === 'committed') {
        onStarted(outcome.value.entries);
        onOpenChange(false);
      } else if (outcome.status !== 'ignored') {
        setStartError(outcome.error);
      }
    }));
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
    : Object.values(plan.kept).reduce((total, count) => total + count, 0);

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
                <p className="c-feedback-text" data-tone="error">{t('generate.overflow', { count: number(WIKI_REGENERATE_MAX_ENTRIES) })}</p>
              ) : plan?.unavailable ? (
                <p className="c-feedback-text" data-tone="error">{t(`generate.unavailable.${plan.unavailable}`)}</p>
              ) : plan ? (
                <>
                  <dl className="c-wiki-generate__totals">
                    <div><dt>{t('generate.willWrite')}</dt><dd>{number(plan.entries)}</dd></div>
                    <div><dt>{t('generate.skipped')}</dt><dd>{number(skipped)}</dd></div>
                    <div><dt>{t('generate.lanes')}</dt><dd>{number(plan.lanes)}</dd></div>
                  </dl>
                  <ul className="c-wiki-generate__notes">
                    {skippedParts.length > 0 ? <li>{t('generate.skippedBecause', { reasons: skippedParts.join(' · ') })}</li> : null}
                    {plan.unavailableWorks.length > 0 ? (
                      <li>{t('generate.someUnavailable', { works: plan.unavailableWorks.join(locale === 'zh' ? '、' : ', ') })}</li>
                    ) : null}
                    <li>{plan.entries === 0 ? t('generate.nothing') : t(scope === 'missing' ? 'generate.follow' : 'generate.followReview')}</li>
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
            <Button disabled={starting || plan === null || plan.entries === 0 || plan.overflow} type="submit">
              {starting
                ? t('generate.starting')
                : t(plan?.entries === 1 ? 'generate.confirmOne' : 'generate.confirm', { count: number(plan?.entries ?? 0) })}
            </Button>
          </WorkshopOverlayFooter>
        </form>
      </WorkshopModalContent>
    </Dialog>
  );
}
