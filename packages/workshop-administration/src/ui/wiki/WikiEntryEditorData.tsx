'use client';
import { codePointLimit } from '@daoyuan/ui/code-point-limit';
import { workshopPackageLocalNameOf } from '@daoyuan/content/workshop-identity';
import { useState } from 'react';

import {
  builtinWikiCharacterFacetValues,
  WIKI_CHARACTER_FACET_FIELDS,
  type WikiCharacterFacetField,
} from '@daoyuan/content/wiki-dataset/character-facets';
import { workshopWikiEntryId } from '@daoyuan/content/wiki-dataset/identity';
import { useWorkshopWikiVisibility } from '@daoyuan/content/wiki-dataset/visibility';
import { workshopEntryPath } from '@daoyuan/content/wiki-dataset/routes';
import { selectMessage, type LocalizedText } from '@daoyuan/i18n/core';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { DocumentLink } from '@daoyuan/ui/document-link';
import { Field, FieldDescription, FieldLabel, FieldLegend, FieldSet } from '@daoyuan/ui/field';
import { Input } from '@daoyuan/ui/input';
import { Textarea } from '@daoyuan/ui/textarea';
import { shouldWithdrawWorkshopData, useWorkshopDataReload, workshopDataFailureKind } from '@daoyuan/workshop-client/data';
import { ReturnLink } from '@daoyuan/workshop-client/shell/ReturnLink';
import { FailureDetails } from '@daoyuan/workshop-client/shell/FailureDetails';
import { workshopDataFailureDetails, workshopMutationFailureDetails } from '@daoyuan/workshop-client/shell/client-http';
import {
  type WikiEntryEditorView,
  type WikiEntryRevisionCommand,
} from '@daoyuan/workshop-administration/domain';
import { WIKI_ENTRY_TEXT_LIMITS } from '@daoyuan/content/wiki-dataset/entry-content';
import {
  packageGovernanceRoute,
  wikiEntryAdministrationRoute,
  wikiPackageAdministrationRoute,
} from '@daoyuan/workshop-administration/routes';
import * as Effect from 'effect/Effect';
import { runPromise } from '@daoyuan/effect-kit/run';
import { portStep } from '@daoyuan/effect-kit/ports';

import { useAdministrationMutation } from '../actions/administration-mutation';
import { AdministrationNotice, reloadedAdministrationNotice, type AdministrationNoticeState } from '../actions/administration-notice';
import { AdministrationPage } from '../admin-page';
import { AdministrationDataState, isAdministrationRecordMissing } from '../data/AdministrationDataState';
import { messages as dataMessages } from '../data/messages';
import { formatAdministrationDateTime } from '../format';
import {
  selectWikiEntryRevision,
  useWikiEntryEditor,
  useWikiEntryRevision,
  wikiAdministrationDataKeys,
  WIKI_ENTRY_REVISION_REPORT,
} from './client';
import {
  initialWikiEntryForm,
  sameWikiEntryForm,
  wikiEntryContentOfForm,
  type WikiEntryForm,
} from './entry-form';
import { messages } from './messages';

type Action = WikiEntryRevisionCommand['data']['action'];
type TextField = Exclude<keyof WikiEntryForm, 'facets'>;

function notice(tone: 'success' | 'error', key: keyof typeof messages.en, error?: unknown): AdministrationNoticeState {
  return {
    tone,
    text: selectMessage(messages, key) satisfies LocalizedText,
    ...(error === undefined ? {} : { error, details: workshopMutationFailureDetails(error, WIKI_ENTRY_REVISION_REPORT) }),
  };
}

/** The entry's public Wiki path; the Wiki is another application on this origin. */
function wikiEntryPath(view: WikiEntryEditorView): string | null {
  if (view.kind === null) return null;
  return workshopEntryPath(view.kind, workshopWikiEntryId(view.entryId));
}

function EntryStatus({ view, base }: Readonly<{ view: WikiEntryEditorView; base: string | null }>) {
  const t = useTranslations(messages);
  const head = view.head;
  const wikiPath = wikiEntryPath(view);
  const showWikiLink = useWorkshopWikiVisibility(view.published === 'live' && wikiPath !== null);
  return (
    <section aria-label={t('editor.status')} className="l-stack">
      <dl className="c-admin-fact-grid">
        <div className="c-admin-fact-grid__item">
          <dt>{t('editor.package')}</dt>
          <dd className="c-mono" title={view.packageId}>{workshopPackageLocalNameOf(view.packageId)}</dd>
        </div>
        <div className="c-admin-fact-grid__item">
          <dt>{t('editor.selected')}</dt>
          <dd>
            {head === null ? t('editor.none') : (
              <>
                <Badge variant={head.revision.visibility === 'listed' ? 'default' : 'secondary'}>
                  {t(`visibility.${head.revision.visibility}`)}
                </Badge>{' '}
                <Badge variant="outline">{t(`author.${head.revision.contentAuthor}`)}</Badge>
              </>
            )}
          </dd>
        </div>
        <div className="c-admin-fact-grid__item">
          <dt>{t('editor.source')}</dt>
          <dd>
            {head === null ? t('editor.none') : head.sourceAvailable
              ? `v${head.revision.sourceVersion}`
              : t('editor.sourceUnavailable', { version: head.revision.sourceVersion })}
          </dd>
        </div>
        <div className="c-admin-fact-grid__item">
          <dt>{t('editor.latest')}</dt>
          <dd>
            {view.latestRelease === null ? t('editor.none') : view.latestRelease.containsEntry
              ? `v${view.latestRelease.version}`
              : t('editor.latestWithout', { version: view.latestRelease.version })}
          </dd>
        </div>
        <div className="c-admin-fact-grid__item">
          <dt>{t('editor.public')}</dt>
          <dd>{view.public ? t('editor.publicYes') : t('editor.publicNo')}</dd>
        </div>
        <div className="c-admin-fact-grid__item">
          <dt>{t('editor.catalog')}</dt>
          <dd>
            {t(`published.${view.published}`)}
            {showWikiLink && wikiPath !== null ? (
              <> · <DocumentLink href={wikiPath} rel="noreferrer" target="_blank">{t('editor.openOnWiki')}</DocumentLink></>
            ) : null}
          </dd>
        </div>
      </dl>
      {view.packageWithdrawn
        ? <p className="c-feedback-text" data-tone="warning">{t('packages.withdrawn')}</p>
        : null}
      {(head?.revision.revisionId ?? null) !== base
        ? <p className="c-feedback-text" data-tone="warning">{t('editor.changedElsewhere')}</p>
        : null}
    </section>
  );
}

function useRevisionPreview(entryId: string, view: WikiEntryEditorView | undefined) {
  const [viewedId, setViewedId] = useState<string | null>(null);
  const viewed = view?.history.find(({ revisionId }) => revisionId === viewedId);
  const isHead = viewedId === view?.head?.revision.revisionId;
  const revisionRead = useWikiEntryRevision(entryId, viewed && !isHead ? viewed.revisionId : null);
  const content = isHead ? view?.head?.content : revisionRead.data?.content;
  return { viewed, setViewedId, revisionRead, content };
}

type RevisionPreview = ReturnType<typeof useRevisionPreview>;

function History({
  view,
  preview,
  disabled,
  onRestore,
}: Readonly<{
  view: WikiEntryEditorView;
  preview: RevisionPreview;
  disabled: boolean;
  onRestore: (revisionId: string) => void;
}>) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const { viewed, setViewedId, revisionRead, content } = preview;
  const headId = view.head?.revision.revisionId ?? null;

  return (
    <section aria-label={t('history.title')} className="l-stack">
      <h2>{t('history.title')}</h2>
      {view.history.length === 0 ? <p className="c-rowlist__id">{t('history.empty')}</p> : (
        <div className="c-rowlist">
          {view.history.map((revision) => (
            <div className="c-rowlist__row" key={revision.revisionId}>
              <div className="c-rowlist__main">
                <div className="c-rowlist__title">
                  <h3 className="c-rowlist__name">{revision.title ?? revision.revisionId}</h3>
                  {revision.revisionId === headId ? <Badge>{t('history.current')}</Badge> : null}
                  <Badge variant={revision.visibility === 'listed' ? 'outline' : 'secondary'}>
                    {t(`visibility.${revision.visibility}`)}
                  </Badge>
                  <Badge variant="outline">{t(`author.${revision.contentAuthor}`)}</Badge>
                </div>
                <p className="c-rowlist__id">
                  {formatAdministrationDateTime(revision.createdAt, locale)}
                  {' · '}
                  {revision.actorName === null
                    ? t('history.automatic')
                    : t('history.by', { name: revision.actorName })}
                  {' · '}
                  {t('history.source', { version: revision.sourceVersion })}
                </p>
              </div>
              <div className="c-rowlist__actions">
                <Button onClick={() => setViewedId(revision.revisionId)} type="button" variant="outline">
                  {t('history.view')}
                </Button>
                {revision.revisionId === headId ? null : (
                  <Button
                    disabled={disabled}
                    onClick={() => { onRestore(revision.revisionId); }}
                    type="button"
                    variant="outline"
                  >
                    {t('history.restore')}
                  </Button>
                )}
              </div>
            </div>
          ))}
        </div>
      )}
      {viewed === undefined ? null : (
        <section aria-label={t('history.viewing')} className="l-stack">
          <h3>{t('history.viewing')}</h3>
          <p className="c-rowlist__id">
            {formatAdministrationDateTime(viewed.createdAt, locale)}
            {' · '}{t('history.source', { version: viewed.sourceVersion })}
          </p>
          {revisionRead.error ? (
            <>
              <p className="c-feedback-text" data-tone="error">{t('history.loadFailed')}</p>
              <FailureDetails {...workshopDataFailureDetails(revisionRead.error)} />
              <Button onClick={() => { void revisionRead.mutate(); }} type="button" variant="outline">{t('history.retry')}</Button>
            </>
          ) : content ? (
            <>
              <p><strong>{content.title}</strong></p>
              <p>{content.summary}</p>
              <pre className="c-admin-wiki-source">{content.body}</pre>
            </>
          ) : <p role="status">{t('history.loading')}</p>}
          <Button onClick={() => setViewedId(null)} type="button" variant="outline">{t('history.close')}</Button>
        </section>
      )}
    </section>
  );
}

function WikiEntryEditor({
  view,
  preview,
  reload,
}: Readonly<{ view: WikiEntryEditorView; preview: RevisionPreview; reload: () => Promise<unknown> }>) {
  const { locale } = useLocale();
  const t = useTranslations(messages);
  const [form, setForm] = useState<WikiEntryForm>(() => initialWikiEntryForm(view));
  /** The head this form was loaded from; every command names it as its base. */
  const [base, setBase] = useState<string | null>(view.head?.revision.revisionId ?? null);
  /**
   * The revision a restore selected, whose text replaces the form's once a read brings it as the
   * head. Until then the base is ahead of the head shown, so writing stays paused.
   */
  const [restored, setRestored] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<AdministrationNoticeState | null>(null);
  const { pending, run: runMutation } = useAdministrationMutation(reload);
  const headId = view.head?.revision.revisionId ?? null;
  const kind = view.kind;

  if (restored !== null && restored === headId) {
    setRestored(null);
    setForm(initialWikiEntryForm(view));
  }

  function field(name: TextField) {
    return {
      id: `wiki-entry-${name}`,
      value: form[name],
      onChange: (event: { target: { value: string } }) => {
        setForm((current) => ({ ...current, [name]: event.target.value }));
      },
    };
  }

  function facetField(name: WikiCharacterFacetField) {
    return {
      id: `wiki-entry-facet-${name}`,
      value: form.facets[name],
      onChange: (event: { target: { value: string } }) => {
        setForm((current) => ({ ...current, facets: { ...current.facets, [name]: event.target.value } }));
      },
    };
  }

  function loadLatest(): void {
    setForm(initialWikiEntryForm(view));
    setBase(headId);
    setRestored(null);
    setFeedback(null);
  }

  /** Runs a command; `selected` receives the revision it selected, by default the form's new base. */
  function run(action: Action, selected: (revisionId: string) => void = setBase): Promise<void> {
    return runPromise(Effect.gen(function* () {
      const outcome = yield* portStep(() => runMutation({ base, action }, (operationId) => (
        selectWikiEntryRevision(view.entryId, { operationId, base, action })
      )));
      switch (outcome.status) {
        case 'ignored':
          return;
        case 'reconciling':
          // The form still holds the text; the reload behind this shows the head it lost to.
          setFeedback(notice('error', 'notice.conflict'));
          return;
        case 'failed':
          setFeedback(notice('error', 'notice.failed', outcome.error));
          return;
        case 'committed': {
          selected(outcome.value.revisionId);
          const saved = notice('success', outcome.value.publication === 'started' ? 'notice.saved' : 'notice.savedNotStarted');
          setFeedback(saved);
          // The revision is selected; only the page could not follow it.
          setFeedback(reloadedAdministrationNotice(yield* portStep(() => outcome.reloaded), saved, {
            reloadFailed: selectMessage(messages, 'notice.savedReloadFailed'),
            report: WIKI_ENTRY_REVISION_REPORT,
          }));
        }
      }
    }));
  }

  function save(): void {
    const content = kind === null ? null : wikiEntryContentOfForm(form, kind);
    if (content === null) {
      setFeedback(notice('error', 'form.invalid'));
      return;
    }
    void run({ type: 'save', content });
  }

  function restore(revisionId: string): void {
    // The restored text replaces the form once the reload after the restore brings it. Edited text
    // is kept instead: the base stays behind the new head, so saving waits for Load latest, as after
    // a conflict.
    const edited = !sameWikiEntryForm(form, initialWikiEntryForm(view));
    void run({ type: 'restore', revisionId }, (revision) => {
      if (edited) return;
      setBase(revision);
      setRestored(revision);
    });
  }

  const stale = headId !== base;
  const canWrite = kind !== null && (view.head !== null || view.source !== null);

  return (
    <div className="l-stack">
      <Button asChild variant="outline">
        <ReturnLink href={wikiPackageAdministrationRoute(view.packageRecordId)}>
          {t('editor.backToPackage')}
        </ReturnLink>
      </Button>
      <EntryStatus base={base} view={view} />
      {stale ? (
        <div className="l-stack">
          <Button onClick={loadLatest} type="button" variant="outline">{t('editor.loadLatest')}</Button>
          <p className="c-rowlist__id">{t('editor.discardWarning')}</p>
        </div>
      ) : null}
      {canWrite ? (
        <form
          className="l-stack"
          onSubmit={(event) => {
            event.preventDefault();
            save();
          }}
        >
          <Field>
            <FieldLabel htmlFor="wiki-entry-title">{t('form.title')}</FieldLabel>
            <Input {...field('title')} {...codePointLimit(WIKI_ENTRY_TEXT_LIMITS.title)} required />
          </Field>
          {kind === 'lore' ? (
            <Field>
              <FieldLabel htmlFor="wiki-entry-category">{t('form.category')}</FieldLabel>
              <Input {...field('category')} {...codePointLimit(WIKI_ENTRY_TEXT_LIMITS.name)} required />
            </Field>
          ) : (
            <>
              <FieldSet>
                <FieldLegend>{t('form.facets')}</FieldLegend>
                <FieldDescription>{t('form.facetsHint')}</FieldDescription>
                {WIKI_CHARACTER_FACET_FIELDS.map((name) => {
                  // The game's own values are suggestions; any other value is kept as written.
                  const suggestions = builtinWikiCharacterFacetValues(name);
                  const { id, ...input } = facetField(name);
                  return (
                    <Field key={name}>
                      <FieldLabel htmlFor={id}>{t(`facet.${name}`)}</FieldLabel>
                      <Input
                        {...input}
                        id={id}
                        list={suggestions.length === 0 ? undefined : `${id}-values`}
                        {...codePointLimit(WIKI_ENTRY_TEXT_LIMITS.title)}
                      />
                      {suggestions.length === 0 ? null : (
                        <datalist id={`${id}-values`}>
                          {suggestions.map((value) => <option key={value} value={value} />)}
                        </datalist>
                      )}
                    </Field>
                  );
                })}
              </FieldSet>
              <Field>
                <FieldLabel htmlFor="wiki-entry-extras">{t('form.extras')}</FieldLabel>
                <Textarea {...field('extras')} rows={4} />
                <FieldDescription>{t('form.extrasHint')}</FieldDescription>
              </Field>
            </>
          )}
          <Field>
            <FieldLabel htmlFor="wiki-entry-aliases">{t('form.aliases')}</FieldLabel>
            <Textarea {...field('aliases')} rows={3} />
            <FieldDescription>{t('form.onePerLine')}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="wiki-entry-keywords">{t('form.keywords')}</FieldLabel>
            <Textarea {...field('keywords')} rows={3} />
            <FieldDescription>{t('form.onePerLine')}</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="wiki-entry-summary">{t('form.summary')}</FieldLabel>
            <Textarea {...field('summary')} {...codePointLimit(WIKI_ENTRY_TEXT_LIMITS.summary)} rows={3} />
          </Field>
          <Field>
            <FieldLabel htmlFor="wiki-entry-body">{t('form.body')}</FieldLabel>
            <Textarea
              {...field('body')}
              className="c-admin-wiki-body"
              {...codePointLimit(WIKI_ENTRY_TEXT_LIMITS.body)}
              rows={24}
            />
            {view.head === null ? null : (
              <FieldDescription>{t(view.head.images.length === 1 ? 'form.imagesOne' : 'form.images', { count: view.head.images.length })}</FieldDescription>
            )}
          </Field>
          <div className="c-toolbar">
            <Button disabled={pending || stale} type="submit">
              {pending ? t('form.saving') : t(view.head?.revision.visibility === 'hidden' ? 'form.saveHidden' : 'form.save')}
            </Button>
            {view.head === null ? null : (
              <Button
                disabled={pending || stale}
                onClick={() => {
                  void run({
                    type: 'set_visibility',
                    visibility: view.head?.revision.visibility === 'listed' ? 'hidden' : 'listed',
                  });
                }}
                type="button"
                variant="outline"
              >
                {view.head.revision.visibility === 'listed' ? t('form.hide') : t('form.republish')}
              </Button>
            )}
          </div>
        </form>
      ) : <p className="c-feedback-text" data-tone="warning">{t('editor.noSource')}</p>}
      <AdministrationNotice notice={feedback} />
      {view.source === null ? null : (
        <details>
          <summary>{t('source.title', { version: view.source.version })}</summary>
          <p className="c-rowlist__id">{view.source.name}</p>
          {view.source.keys.length === 0
            ? null
            : <p className="c-rowlist__id">{t('source.keys', { keys: view.source.keys.join(locale === 'zh' ? '、' : ', ') })}</p>}
          <pre className="c-admin-wiki-source">{view.source.text}</pre>
        </details>
      )}
      <History disabled={pending || stale} onRestore={restore} preview={preview} view={view} />
    </div>
  );
}

export function WikiEntryEditorData({ entryId }: Readonly<{ entryId: string }>) {
  const t = useTranslations(messages);
  const dataCopy = useTranslations(dataMessages);
  const state = useWikiEntryEditor(entryId);
  const preview = useRevisionPreview(entryId, state.data);
  // A missing revision affects just that preview. Losing permission withdraws the whole editor.
  const failure = workshopDataFailureKind(preview.revisionRead.error);
  const denied = !shouldWithdrawWorkshopData(state.error) && (failure === 'authentication' || failure === 'forbidden');
  const retryAccess = () => {
    preview.setViewedId(null);
    return state.mutate(undefined, { revalidate: true });
  };
  const reloadData = useWorkshopDataReload();
  const reload = () => reloadData([wikiAdministrationDataKeys.entry(entryId)]);
  return (
    <AdministrationPage
      actions={denied && failure === 'forbidden' ? (
        <Button onClick={() => { void retryAccess(); }} type="button" variant="outline">{t('history.retry')}</Button>
      ) : null}
      entityHead={isAdministrationRecordMissing(state.error)}
      lead={t('editor.lead')}
      section="packages"
      title={t('editor.title')}
    >
      <AdministrationDataState
        loadingDescription={t('editor.loadingDescription')}
        loadingTitle={t('editor.loadingTitle')}
        missing={{
          title: dataCopy('administrationmissing.wikiEntryTitle'),
          requested: entryId,
          back: {
            href: packageGovernanceRoute(),
            label: dataCopy('administrationmissing.backToWorks'),
            list: dataCopy('administrationmissing.works'),
          },
        }}
        returnTo={wikiEntryAdministrationRoute(entryId)}
        state={denied ? { data: undefined, error: preview.revisionRead.error, mutate: retryAccess } : state}
      >
        {(view) => <WikiEntryEditor key={view.entryId} preview={preview} reload={reload} view={view} />}
      </AdministrationDataState>
    </AdministrationPage>
  );
}
