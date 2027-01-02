'use client';

import { describeDirectoryInjection } from '@daoyuan/card-data/directory-injection/messages';
import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import {
  workshopTavernOwnerConcernsCurrentCard,
  type WorkshopTavernInstallationInspectionV1,
  type WorkshopTavernInstallationRecordV1,
  type WorkshopTavernInstallationStatusV1,
  type WorkshopTavernMaintenanceRepairV1,
  type WorkshopTavernMaintenanceSummaryV1,
  type WorkshopTavernResetGap,
  type WorkshopTavernResetSummary,
  type WorkshopTavernGlobalResetSummaryV1,
} from '@daoyuan/domain/tavern';
import {
  ArrowRight,
  BookMarked,
  CircleAlert,
  ShieldCheck,
  Trash2,
  TriangleAlert,
  UserRound,
} from 'lucide-react';
import { useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';

import {
  getCapturedDirectoryInjection,
  subscribeCapturedDirectoryInjection,
} from '@daoyuan/previewer/workshop/client/directory-injection-status';
import { publishWorkshopMigrationHandoff } from '@daoyuan/previewer/workshop/client/migration-handoff';
import { presentWorkshopTavernActionError } from '@daoyuan/previewer/workshop/client/tavern-action-error';
import { formatWorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import { FailureUploadSwitch } from '@daoyuan/ui/diagnostics-upload';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Notice } from '@daoyuan/ui/notice';
import { useRememberedState } from '@daoyuan/workshop-client/shell/use-remembered-state';
import { RefreshActionButton } from '@daoyuan/ui/refresh-action-button';
import { publicPageRoute } from '@daoyuan/workshop-client/navigation';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { HighRiskConfirmDialog } from '@daoyuan/workshop-client/shell/HighRiskConfirmDialog';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import {
  buildWorkshopDoctorModel,
  presentWorkshopReset,
  type WorkshopDoctorModel,
  type WorkshopDoctorOption,
  type WorkshopResetPreview,
} from './doctor-model';
import {
  getBrowserWorkshopTavernMaintenanceStore,
  type WorkshopMaintenanceIntent,
  type WorkshopMaintenanceState,
  type WorkshopMaintenanceStore,
} from './maintenance-store';
import { tavernMigrationMessages } from './messages';
import { buildWorkshopMigrationSources, type WorkshopMigrationSource } from './migration-model';
import styles from './tavern-migration.module.css';

type Translate = ReturnType<typeof useTranslations<keyof typeof tavernMigrationMessages.en>>;
type Tone = 'success' | 'warning' | 'danger' | 'neutral';

const VIEWS = ['installations', 'doctor', 'migrate', 'reset', 'global-reset'] as const;
type View = typeof VIEWS[number];
/** Packages shown on a row before the rest collapse into a count. */
const VISIBLE_PACKAGES = 4;

const STATUS_TONES = {
  bound: 'success',
  orphan: 'warning',
  detached: 'neutral',
  dangling: 'warning',
  ambiguous: 'warning',
  invalid: 'danger',
  unreadable: 'danger',
} as const satisfies Record<WorkshopTavernInstallationStatusV1, Tone>;

const TONE_BADGES = {
  success: 'success',
  warning: 'warning',
  danger: 'destructive',
  neutral: 'outline',
} as const satisfies Record<Tone, string>;

/** Rows lead with the owning card: Workshop book names are generated identifiers. */
function recordTitle(record: WorkshopTavernInstallationRecordV1, cardName: string, t: Translate): string {
  if (record.status === 'dangling') return t('title.dangling');
  const { owner } = record;
  switch (owner.relation) {
    case 'current': return owner.displayName ?? cardName;
    case 'other': return owner.displayName ?? t('owner.otherUnnamed');
    case 'missing': return t('owner.missing');
    case 'unknown': return t('owner.unknown');
    case 'none': return t('owner.none');
  }
}

function recordMeta(record: WorkshopTavernInstallationRecordV1, t: Translate): string {
  const name = record.nameTruncated ? `${record.worldbookName} ${t('nameTruncated')}` : record.worldbookName;
  if (record.status === 'dangling' && record.owner.relation !== 'current' && record.owner.displayName !== null) {
    return `${name} · ${t('owner.danglingOther', { name: record.owner.displayName })}`;
  }
  return record.owner.linkingCardCount > 1
    ? `${name} · ${t('linkingCards', { count: record.owner.linkingCardCount })}`
    : name;
}

function formatSummary(summary: WorkshopTavernMaintenanceSummaryV1, t: Translate): string {
  return (['bind', 'unbind', 'detach', 'delete'] as const)
    .filter((op) => summary[op] > 0)
    .map((op) => t(`summary.${op}`, { count: summary[op] }))
    .join(t('summary.separator'));
}

function formatPreparedSummary(
  summary: WorkshopTavernMaintenanceSummaryV1 | WorkshopTavernResetSummary | WorkshopTavernGlobalResetSummaryV1,
  t: Translate,
): string {
  if ('worldbooks' in summary) {
    if ('characters' in summary) {
      return t('globalReset.summary', {
        characters: summary.characters,
        worldbooks: summary.worldbooks,
        regexes: summary.regexes,
        scripts: summary.scripts,
        unrecognized: summary.unrecognized,
        retained: summary.retained,
        failures: summary.failures,
      });
    }
    // A host before v13 can leave the core in place without naming the gap.
    const key = summary.coreRestoreAvailable || summary.gaps !== undefined ? 'reset.summary' : 'reset.summaryWithoutCore';
    return t(key, {
      worldbooks: summary.worldbooks,
      restored: summary.coreWorldbookEntries + summary.coreRegexes + summary.coreScripts,
      extensions: summary.exclusiveRegexes + summary.exclusiveScripts,
    });
  }
  return formatSummary(summary, t);
}

function PackageChips({ record, t }: Readonly<{ record: WorkshopTavernInstallationRecordV1; t: Translate }>) {
  if (record.status === 'dangling') return null;
  if (record.installation === null) return <p className={styles.rowNote}>{t('noInstallation')}</p>;
  const { packages } = record.installation;
  if (packages.length === 0) return <p className={styles.rowNote}>{t('noPackages')}</p>;
  const hidden = packages.length - VISIBLE_PACKAGES;
  return (
    <ul aria-label={t('packages')} className={styles.chips}>
      {packages.slice(0, VISIBLE_PACKAGES).map((item) => (
        <li
          className={styles.chip}
          data-automatic={item.installationOwnership === 'automatic' || undefined}
          key={item.packageId}
          title={item.installationOwnership === 'automatic' ? t('automatic') : undefined}
        >
          <span className={styles.chipName}>{item.displayName}</span>
          <span className={styles.chipVersion}>{item.version}</span>
        </li>
      ))}
      {hidden > 0 ? <li className={styles.chip}>{t('morePackages', { count: hidden })}</li> : null}
    </ul>
  );
}

function RecordReasons({
  record,
  t,
  omit = [],
}: Readonly<{
  record: WorkshopTavernInstallationRecordV1;
  t: Translate;
  /** Reasons the surrounding group already explains. */
  omit?: readonly WorkshopTavernInstallationRecordV1['reasons'][number][];
}>) {
  const reasons = record.reasons.filter((reason) => !omit.includes(reason));
  if (reasons.length === 0) return null;
  return (
    <ul className={styles.reasons}>
      {reasons.map((reason) => (
        <li key={reason}>
          <TriangleAlert aria-hidden="true" />
          {t(`reason.${reason}`)}
        </li>
      ))}
    </ul>
  );
}

/** One Workshop book or card link: owner, book, status, problems and packages. */
function RecordRow({
  record,
  cardName,
  current,
  t,
  action,
  children,
}: Readonly<{
  record: WorkshopTavernInstallationRecordV1;
  cardName: string;
  current: boolean;
  t: Translate;
  action?: ReactNode;
  children?: ReactNode;
}>) {
  const tone = STATUS_TONES[record.status];
  return (
    <li className={styles.row}>
      <span aria-hidden="true" className={styles.rowIcon} data-tone={tone}>
        {record.status === 'dangling' ? <CircleAlert /> : <BookMarked />}
      </span>
      <div className={styles.rowBody}>
        <div className={styles.rowHead}>
          <span className={styles.rowTitle}>{recordTitle(record, cardName, t)}</span>
          {current ? <Badge variant="info">{t('currentCard')}</Badge> : null}
          <Badge className={styles.rowStatus} variant={TONE_BADGES[tone]}>{t(`status.${record.status}`)}</Badge>
        </div>
        <p className={styles.rowMeta}>{recordMeta(record, t)}</p>
        <RecordReasons record={record} t={t} />
        <PackageChips record={record} t={t} />
        {record.status === 'unreadable' && record.diagnostic !== undefined ? (
          <div className={styles.rowFooter}>
            <span className={styles.rowNote}>{t('unreadableDiagnostic')}</span>
            <CopyDiagnosticsButton report={formatWorkshopLocalPreviewFailureDetails([{
              code: 'worldbook-unreadable',
              ...record.diagnostic,
            }])}
            />
          </div>
        ) : null}
        {children}
      </div>
      {action === undefined ? null : <div className={styles.rowFooter}>{action}</div>}
    </li>
  );
}

function Group({ title, description, children }: Readonly<{ title: string; description?: string; children: ReactNode }>) {
  return (
    <section aria-label={title} className={styles.group}>
      <div className={styles.groupHead}>
        <h3 className={styles.groupTitle}>{title}</h3>
        {description === undefined ? null : <p className={styles.groupDescription}>{description}</p>}
      </div>
      {children}
    </section>
  );
}

function EmptyState({ icon, title, description }: Readonly<{ icon: ReactNode; title: string; description: string }>) {
  return (
    <div className={styles.empty}>
      <span aria-hidden="true" className={styles.emptyIcon}>{icon}</span>
      <p className={styles.emptyTitle}>{title}</p>
      <p className={styles.emptyDescription}>{description}</p>
    </div>
  );
}

function CardSummary({
  problems,
  state,
  onRefresh,
  t,
}: Readonly<{
  problems: number;
  state: WorkshopMaintenanceState;
  onRefresh(): void;
  t: Translate;
}>) {
  const { inspection } = state;
  const installation = inspection?.records.find(({ handle }) => handle === inspection.currentCard.managedHandle);
  const [tone, text]: readonly [Tone, string] = inspection === null
    ? ['neutral', state.operation.status === 'inspecting' ? t('inspecting') : t('notInspected')]
    : problems > 0
      ? ['warning', t('card.problems', { count: problems })]
      : installation === undefined
        ? ['neutral', t('card.noInstallation')]
        : ['success', t('card.installed', { count: installation.installation?.packages.length ?? 0 })];
  return (
    <div className={styles.card}>
      <span aria-hidden="true" className={styles.cardIcon}><UserRound /></span>
      <div className={styles.cardBody}>
        <p className={styles.cardEyebrow}>{t('card.eyebrow')}</p>
        <p className={styles.cardName}>{inspection?.currentCard.displayName ?? t('card.unknown')}</p>
        <p className={styles.cardStatus} data-tone={tone}>
          <span aria-hidden="true" className={styles.statusDot} />
          {text}
        </p>
      </div>
      <RefreshActionButton
        disabled={state.operation.status !== 'idle'}
        label={t('refresh')}
        onClick={onRefresh}
        pending={state.operation.status === 'inspecting'}
        pendingLabel={t('inspecting')}
        size="icon-sm"
      />
    </div>
  );
}

function InstallationsView({ inspection, t }: Readonly<{ inspection: WorkshopTavernInstallationInspectionV1; t: Translate }>) {
  if (inspection.records.length === 0) {
    return <EmptyState description={t('emptyDescription')} icon={<BookMarked />} title={t('empty')} />;
  }
  const cardName = inspection.currentCard.displayName;
  const current: WorkshopTavernInstallationRecordV1[] = [];
  const others: WorkshopTavernInstallationRecordV1[] = [];
  for (const record of inspection.records) {
    (workshopTavernOwnerConcernsCurrentCard(record.owner) ? current : others).push(record);
  }
  const rows = (records: readonly WorkshopTavernInstallationRecordV1[]) => (
    <ul className={styles.rows}>
      {records.map((record) => (
        <RecordRow
          cardName={cardName}
          current={record.handle === inspection.currentCard.managedHandle}
          key={record.handle}
          record={record}
          t={t}
        />
      ))}
    </ul>
  );
  return (
    <>
      <p className={styles.intro}>{t('installations.description')}</p>
      <Group title={t('group.currentCard')}>
        {current.length === 0 ? <p className={styles.groupEmpty}>{t('card.noInstallation')}</p> : rows(current)}
      </Group>
      {others.length > 0 ? <Group title={t('group.others')}>{rows(others)}</Group> : null}
    </>
  );
}

function ChoiceRow({
  name,
  checked,
  disabled,
  onSelect,
  label,
  children,
}: Readonly<{
  name: string;
  checked: boolean;
  disabled: boolean;
  onSelect(): void;
  label: string;
  children: ReactNode;
}>) {
  return (
    <li className={styles.choice} data-checked={checked || undefined} data-disabled={disabled || undefined}>
      <label className={styles.choiceLabel}>
        <input
          aria-label={label}
          checked={checked}
          className={styles.radio}
          disabled={disabled}
          name={name}
          onChange={onSelect}
          type="radio"
        />
        <span className={styles.choiceBody}>{children}</span>
      </label>
    </li>
  );
}

function ChoiceSummary({
  title,
  meta,
  record,
  t,
}: Readonly<{ title: string; meta: string; record: WorkshopTavernInstallationRecordV1; t: Translate }>) {
  return (
    <>
      <span className={styles.rowHead}>
        <span className={styles.rowTitle}>{title}</span>
        <Badge className={styles.rowStatus} variant={TONE_BADGES[STATUS_TONES[record.status]]}>
          {t(`status.${record.status}`)}
        </Badge>
      </span>
      <span className={styles.rowMeta}>{meta}</span>
      <RecordReasons omit={['multiple-candidates']} record={record} t={t} />
      <PackageChips record={record} t={t} />
    </>
  );
}

function ActionBar({ hint, children }: Readonly<{ hint?: string | null; children: ReactNode }>) {
  return (
    <div className={styles.actionBar}>
      {hint ? <p className={styles.actionHint}>{hint}</p> : <span />}
      <div className={styles.actions}>{children}</div>
    </div>
  );
}

function DoctorView({
  inspection,
  doctor,
  busy,
  onRepair,
  onDelete,
  onOpenEntries,
  t,
}: Readonly<{
  inspection: WorkshopTavernInstallationInspectionV1;
  doctor: WorkshopDoctorModel;
  busy: boolean;
  /** Called before the configuration page opens, where installed entries are checked. */
  onOpenEntries: (() => void) | undefined;
  onRepair(option: WorkshopDoctorOption): void;
  onDelete(record: WorkshopTavernInstallationRecordV1, repairs: readonly WorkshopTavernMaintenanceRepairV1[] | null): void;
  t: Translate;
}>) {
  const { locale } = useLocale();
  const captured = useSyncExternalStore(subscribeCapturedDirectoryInjection, getCapturedDirectoryInjection, () => null);
  const unfiltered = captured && describeDirectoryInjection(captured, locale);
  const cardName = inspection.currentCard.displayName;
  const name = useId();
  const keepOptions = doctor.options.filter(({ kind }) => kind === 'keep');
  const single = doctor.options.find(({ kind }) => kind !== 'keep');
  const [selected, setSelected] = useState<string | null>(null);
  const chosen = keepOptions.find((option) => option.keep?.handle === selected) ?? null;
  const problems = [...doctor.strayLinks, ...doctor.brokenClaims, ...doctor.unrepairable];
  const singleLabel = single?.kind === 'reconnect' ? t('doctor.reconnect') : t('doctor.removeLinks');
  const singleDescription = single === undefined ? '' : [
    single.kind === 'reconnect' && single.keep !== null
      ? t('doctor.reconnectDescription', { name: recordTitle(single.keep, cardName, t) })
      : doctor.strayLinks.length > 0 ? t('doctor.removeLinksDescription', { count: doctor.strayLinks.length }) : null,
    doctor.brokenClaims.length > 0 ? t('doctor.releaseClaimsDescription', { count: doctor.brokenClaims.length }) : null,
  ].filter((part) => part !== null).join(locale === 'zh' ? '' : ' ');

  return (
    <>
      {doctor.healthy ? (
        <EmptyState description={t('doctor.healthy')} icon={<ShieldCheck />} title={t('doctor.healthyTitle')} />
      ) : null}
      {/* Entries belong to the character the preview read, so its finding keeps that read's date and its own check. */}
      <Notice
        action={(
          <Button asChild size="sm" variant="outline">
            <NavigationLink href={publicPageRoute('/workshop/configurations')} onClick={onOpenEntries}>{t('doctor.openEntries')}</NavigationLink>
          </Button>
        )}
        title={unfiltered ? t('doctor.entriesTitle') : undefined}
        tone={unfiltered ? 'warning' : 'info'}
      >
        {unfiltered ? <><p>{unfiltered}</p><p>{t('doctor.entriesRead')}</p></> : t('doctor.entriesElsewhere')}
      </Notice>
      {doctor.unchecked.length > 0 ? (
        <Group
          description={t('doctor.uncheckedDescription', { count: doctor.unchecked.length })}
          title={t('doctor.uncheckedTitle')}
        >
          <ul className={styles.rows}>
            {doctor.unchecked.map((record) => (
              <RecordRow cardName={cardName} current={false} key={record.handle} record={record} t={t} />
            ))}
          </ul>
        </Group>
      ) : null}
      {problems.length > 0 ? (
        <Group title={t('doctor.problems')}>
          <ul className={styles.rows}>
            {problems.map((record) => (
              <RecordRow cardName={cardName} current={false} key={record.handle} record={record} t={t}>
                {doctor.unrepairable.includes(record) ? (
                  <p className={styles.rowNote}>
                    {record.reasons.includes('primary-link') ? t('doctor.unrepairablePrimary') : t('doctor.unrepairableOther')}
                  </p>
                ) : null}
              </RecordRow>
            ))}
          </ul>
        </Group>
      ) : null}
      {single === undefined ? null : (
        <Group description={singleDescription} title={t('doctor.fix')}>
          {single.kind === 'reconnect' && single.keep !== null ? (
            <ul className={styles.rows}>
              <RecordRow cardName={cardName} current={false} record={single.keep} t={t} />
            </ul>
          ) : null}
          <ActionBar hint={single.repairs === null ? t('doctor.optionUnavailable') : null}>
            <Button disabled={busy || single.repairs === null} onClick={() => onRepair(single)} type="button">
              {singleLabel}
            </Button>
          </ActionBar>
        </Group>
      )}
      {keepOptions.length > 0 ? (
        <Group description={t('doctor.chooseDescription')} title={t('doctor.chooseTitle')}>
          <ul aria-label={t('doctor.chooseTitle')} className={styles.rows} role="radiogroup">
            {keepOptions.map((option) => option.keep === null ? null : (
              <ChoiceRow
                checked={selected === option.keep.handle}
                disabled={busy || option.repairs === null}
                key={option.keep.handle}
                label={t('doctor.keepLabel', { name: option.keep.worldbookName })}
                name={name}
                onSelect={() => setSelected(option.keep?.handle ?? null)}
              >
                <ChoiceSummary
                  meta={recordMeta(option.keep, t)}
                  record={option.keep}
                  t={t}
                  title={recordTitle(option.keep, cardName, t)}
                />
              </ChoiceRow>
            ))}
          </ul>
          <ActionBar hint={keepOptions.every(({ repairs }) => repairs === null) ? t('doctor.optionUnavailable') : null}>
            <Button disabled={busy || chosen === null} onClick={() => chosen && onRepair(chosen)} type="button">
              {t('doctor.keep')}
            </Button>
          </ActionBar>
        </Group>
      ) : null}
      {doctor.deletable.length === 0 ? null : (
        <details className={`c-disclosure ${styles.disclosure}`}>
          <summary>
            {t('doctor.deleteTitle')}
            <span className={styles.count}>{doctor.deletable.length}</span>
          </summary>
          <div className="c-disclosure__body">
            <p className={styles.groupDescription}>{t('doctor.deleteDescription')}</p>
            <ul className={styles.rows}>
              {doctor.deletable.map(({ record, repairs }) => (
                <RecordRow
                  action={(
                    <>
                      {repairs === null ? (
                        <span className={styles.rowNote}>
                          {doctor.claimants.length > 1 ? t('doctor.deleteNeedsChoice') : t('doctor.optionUnavailable')}
                        </span>
                      ) : null}
                      <Button
                        aria-label={t('doctor.deleteLabel', { name: record.worldbookName })}
                        className={styles.endAction}
                        disabled={busy || repairs === null}
                        onClick={() => onDelete(record, repairs)}
                        size="sm"
                        type="button"
                        variant="destructive"
                      >
                        <Trash2 aria-hidden="true" data-icon="inline-start" />
                        {t('doctor.delete')}
                      </Button>
                    </>
                  )}
                  cardName={cardName}
                  current={record.handle === inspection.currentCard.managedHandle}
                  key={record.handle}
                  record={record}
                  t={t}
                />
              ))}
            </ul>
          </div>
        </details>
      )}
      <p className={styles.footnote}>{t('doctor.otherCards')}</p>
    </>
  );
}

function MigrateView({
  inspection,
  sources,
  busy,
  onReview,
  t,
}: Readonly<{
  inspection: WorkshopTavernInstallationInspectionV1;
  sources: readonly WorkshopMigrationSource[];
  busy: boolean;
  onReview(source: WorkshopMigrationSource): void;
  t: Translate;
}>) {
  const name = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const source = sources.find(({ handle }) => handle === selected) ?? null;
  const [copySwitches, setCopySwitches] = useState(false);
  return (
    <>
      <p className={styles.intro}>{t('migrate.description')}</p>
      <p className={styles.intro}>{t('migrate.copyDetails')}</p>
      <Group title={t('migrate.source')}>
        {sources.length === 0 ? <p className={styles.groupEmpty}>{t('migrate.noSources')}</p> : (
          <ul aria-label={t('migrate.source')} className={styles.rows} role="radiogroup">
            {sources.map((item) => (
              <ChoiceRow
                checked={selected === item.handle}
                disabled={busy}
                key={item.handle}
                label={t('migrate.sourceLabel', { name: item.label, count: item.packages.length })}
                name={name}
                onSelect={() => { setSelected(item.handle); setCopySwitches(item.packages.length === 0); }}
              >
                {item.record === null ? item.label : <ChoiceSummary
                  meta={recordMeta(item.record, t)}
                  record={item.record}
                  t={t}
                  title={recordTitle(item.record, inspection.currentCard.displayName, t)}
                />}
              </ChoiceRow>
            ))}
          </ul>
        )}
      </Group>
      {source?.switches ? (
        <label>
          <input checked={copySwitches} disabled={busy || source.packages.length === 0} onChange={event => setCopySwitches(event.target.checked)} type="checkbox" />
          {t('migrate.switches', { count: source.switches.length })}
        </label>
      ) : source && <p className={styles.intro}>{t('migrate.noSwitches')}</p>}
      <ActionBar hint={t('migrate.reviewHint')}>
        {source === null || busy ? (
          <Button disabled type="button">
            {t('migrate.review')}
            <ArrowRight aria-hidden="true" data-icon="inline-end" />
          </Button>
        ) : (
          <Button asChild>
            <NavigationLink href={publicPageRoute('/workshop/configurations')} onClick={() => onReview(copySwitches ? source : { ...source, switches: undefined })}>
              {t('migrate.review')}
              <ArrowRight aria-hidden="true" data-icon="inline-end" />
            </NavigationLink>
          </Button>
        )}
      </ActionBar>
    </>
  );
}

function ResetView({
  preview,
  busy,
  onReset,
  prepared,
  t,
}: Readonly<{
  preview: WorkshopResetPreview;
  busy: boolean;
  onReset(): void;
  prepared: WorkshopTavernResetSummary | null;
  t: Translate;
}>) {
  const { deleted, possible, kept } = preview;
  const count = prepared?.worldbookNames.length ?? deleted.length + possible.length;
  const rows = (records: readonly WorkshopTavernInstallationRecordV1[]) => (
    <ul className={styles.rows}>
      {records.map((record) => <RecordRow cardName="" current={record.owner.linkedByCurrentCard} key={record.handle} record={record} t={t} />)}
    </ul>
  );
  return (
    <>
      <p className={styles.intro}>{t('reset.description')}</p>
      <Group title={t('reset.previewTitle')} description={t(possible.length === 0 ? 'reset.previewDescription' : 'reset.previewUpTo', { count })}>
        {count === 0 ? <EmptyState description={t('reset.none')} icon={<ShieldCheck />} title={t('reset.noneTitle')} /> : null}
        {deleted.length === 0 ? null : rows(deleted)}
        {possible.length === 0 ? null : (
          <>
            <p className={styles.intro}>{t('reset.possible', { count: possible.length })}</p>
            {rows(possible)}
          </>
        )}
        {kept.length === 0 ? null : (
          <>
            <p className={styles.intro}>{t('reset.kept', { count: kept.length })}</p>
            {prepared === null ? null : rows(kept)}
          </>
        )}
      </Group>
      <ActionBar hint={t('reset.hint')}>
        <Button disabled={busy || deleted.length + possible.length + kept.length === 0} onClick={onReset} type="button" variant="destructive">
          <Trash2 aria-hidden="true" data-icon="inline-start" />{t('reset.button')}
        </Button>
      </ActionBar>
    </>
  );
}

/** The books a prepared reset leaves in place, named inside its confirmation. */
function KeptWorldbooks({
  records,
  t,
}: Readonly<{ records: readonly WorkshopTavernInstallationRecordV1[]; t: Translate }>) {
  const label = useId();
  return (
    <>
      <p className={styles.intro} id={label}>{t('reset.kept', { count: records.length })}</p>
      <ul aria-labelledby={label} className={styles.keptNames}>
        {records.map((record) => <li key={record.handle}>{recordMeta(record, t)}</li>)}
      </ul>
    </>
  );
}

/** What a prepared reset cannot include, so an incomplete plan never reads as a complete one. */
function ResetGaps({ gaps, t }: Readonly<{ gaps: readonly WorkshopTavernResetGap[]; t: Translate }>) {
  const label = useId();
  return (
    <>
      <p className={styles.intro} id={label}>{t('reset.gaps')}</p>
      <ul aria-labelledby={label} className={styles.keptNames}>
        {gaps.map((gap) => <li key={gap}>{t(`reset.gap.${gap}`)}</li>)}
      </ul>
    </>
  );
}

function GlobalResetView({
  busy,
  onReset,
  prepared,
  t,
}: Readonly<{
  busy: boolean;
  onReset(): void;
  prepared: WorkshopTavernGlobalResetSummaryV1 | null;
  t: Translate;
}>) {
  return (
    <>
      <p className={styles.intro}>{t('globalReset.description')}</p>
      <Group title={t('globalReset.previewTitle')} description={t('globalReset.previewDescription')}>
        {prepared === null ? null : <p className={styles.intro}>{formatPreparedSummary(prepared, t)}</p>}
        <Notice tone="warning">{t('globalReset.irreversible')}</Notice>
      </Group>
      <ActionBar hint={t('globalReset.irreversible')}>
        <Button disabled={busy} onClick={onReset} type="button" variant="destructive">
          <Trash2 aria-hidden="true" data-icon="inline-start" />{t('globalReset.button')}
        </Button>
      </ActionBar>
    </>
  );
}

function phaseText(state: WorkshopMaintenanceState, t: Translate): string | null {
  const { operation } = state;
  switch (operation.status) {
    case 'preparing': return t('phase.preparing');
    case 'applying': return t(`phase.${operation.phase ?? 'preflight'}`);
    default: return null;
  }
}

function LoadingRows({ label }: Readonly<{ label: string }>) {
  return (
    <ul aria-busy="true" aria-label={label} className={styles.rows}>
      {[0, 1, 2].map((index) => (
        <li className={styles.row} key={index}>
          <span className={styles.skeletonIcon} />
          <span className={styles.rowBody}>
            <span className={styles.skeletonTitle} />
            <span className={styles.skeletonMeta} />
          </span>
        </li>
      ))}
    </ul>
  );
}

/** The Settings › Migration content for one maintenance store. */
export function TavernMigrationSection({
  store,
  onNavigateToPreview,
  readCurrentCardManifest,
}: Readonly<{
  store: WorkshopMaintenanceStore;
  /** Called before this section opens Local Preview, for a migration it handed over or for the entries checked there. */
  onNavigateToPreview?: () => void;
  readCurrentCardManifest?: (cardName: string) => Promise<unknown>;
}>) {
  const t = useTranslations(tavernMigrationMessages);
  const { locale } = useLocale();
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  // Remembered for the page's life: Review hands off to Local Preview and closes the dialog around it.
  const [view, setView] = useRememberedState<View>('tavern-migration-view', 'installations');
  const { bridge, inspection, operation, failure } = state;
  const supported = bridge.status === 'ready' && bridge.installationMaintenance === true;
  const busy = operation.status !== 'idle';

  useEffect(() => {
    store.activate();
  }, [store]);

  useEffect(() => {
    if (supported && inspection === null && operation.status === 'idle' && failure === null) {
      void store.inspect();
    }
  }, [failure, inspection, operation.status, store, supported]);

  const doctor = useMemo(() => (inspection === null ? null : buildWorkshopDoctorModel(inspection)), [inspection]);
  const reset = useMemo(() => inspection === null ? null : presentWorkshopReset(inspection, null), [inspection]);
  const sources = useMemo(() => inspection === null ? [] : buildWorkshopMigrationSources(inspection), [inspection]);

  if ('failure' in bridge) {
    return (
      <Notice
        action={<CopyDiagnosticsButton report={formatWorkshopLocalPreviewFailureDetails([bridge.failure])} />}
        role="alert"
        tone="error"
      >
        {t('connection.failed')}
        <FailureUploadSwitch upload={bridge.failure.upload} />
      </Notice>
    );
  }
  if (bridge.status !== 'ready') {
    return (
      <Notice tone="info">
        {bridge.status === 'connecting'
          ? t('connection.connecting')
          : bridge.status === 'unavailable'
            ? t('connection.unavailable')
            : t('connection.invalidated')}
      </Notice>
    );
  }
  if (!supported) {
    return <Notice tone="warning" title={t('unsupportedTitle')}>{t('unsupportedDescription')}</Notice>;
  }

  const prepare = (intent: WorkshopMaintenanceIntent, repairs: readonly WorkshopTavernMaintenanceRepairV1[] | null) => {
    if (repairs !== null) void store.prepare(intent, repairs);
  };
  const pending = operation.status === 'prepared' || operation.status === 'applying' ? operation : null;
  const visibleViews = VIEWS.filter((item) => (
    (item !== 'reset' || bridge.installationReset === true)
    && (item !== 'global-reset' || bridge.installationGlobalReset === true)
  ));
  const activeView = visibleViews.includes(view) ? view : 'installations';
  const progress = phaseText(state, t);
  const preparedReset = pending !== null && 'worldbookNames' in pending.prepared.summary ? pending.prepared.summary : null;
  const plannedReset = inspection === null || preparedReset === null ? null : presentWorkshopReset(inspection, preparedReset);
  const resetPreview = plannedReset ?? reset;
  const problems = doctor?.problemCount ?? 0;
  const counts: Partial<Record<View, number>> = {
    installations: inspection?.records.length ?? 0,
    doctor: problems,
    reset: reset === null ? 0 : reset.deleted.length + reset.possible.length,
  };

  return (
    <div className={styles.section}>
      <CardSummary problems={problems} onRefresh={() => void store.inspect()} state={state} t={t} />
      <div aria-label={t('views')} className={`c-segmented c-segmented--fill c-segmented--wrap ${styles.views}`} role="group">
        {visibleViews.map((item) => {
          const count = counts[item];
          return (
            <button
              aria-pressed={activeView === item}
              className="c-segmented__item"
              key={item}
              onClick={() => setView(item)}
              type="button"
            >
              {t(`view.${item}`)}
              {count ? (
                <span className={styles.count} data-alert={item === 'doctor' || undefined}>
                  <span className={styles.visuallyHidden}>(</span>{count}<span className={styles.visuallyHidden}>)</span>
                </span>
              ) : null}
            </button>
          );
        })}
      </div>
      {progress === null ? null : (
        <p className={styles.progress} role="status">
          <LoadingIcon data-icon="inline-start" />
          {progress}
        </p>
      )}
      {failure === null ? null : (
        <Notice
          action={<CopyDiagnosticsButton report={formatWorkshopLocalPreviewFailureDetails([failure.diagnostic])} />}
          onDismiss={store.dismissFailure}
          role="alert"
          title={t('failureTitle')}
          tone="error"
        >
          {presentWorkshopTavernActionError(failure.action, failure.error, locale, 'notice')}
          <FailureUploadSwitch upload={failure.diagnostic.upload} />
        </Notice>
      )}
      {state.completed === null ? null : <Notice role="status" tone="info">{t('completed')}</Notice>}
      {inspection === null ? (
        operation.status === 'inspecting' ? <LoadingRows label={t('inspecting')} /> : (
          <ActionBar hint={t('notInspected')}>
            <Button disabled={busy} onClick={() => void store.inspect()} size="sm" type="button">{t('inspect')}</Button>
          </ActionBar>
        )
      ) : (
        <div className={styles.view}>
          <CoverageNotices
            busy={busy}
            inspection={inspection}
            onRetry={() => void store.inspect()}
            onContinue={activeView !== 'migrate' && sources.length > 0 ? () => setView('migrate') : undefined}
            t={t}
          />
          {activeView === 'installations' ? <InstallationsView inspection={inspection} t={t} /> : null}
          {activeView === 'doctor' && doctor !== null ? (
            <DoctorView
              busy={busy}
              doctor={doctor}
              inspection={inspection}
              onDelete={(record, repairs) => prepare(
                { kind: 'delete', handle: record.handle, worldbookName: record.worldbookName },
                repairs,
              )}
              onOpenEntries={onNavigateToPreview}
              onRepair={(option) => prepare({ kind: 'repair', keepHandle: option.keep?.handle ?? null }, option.repairs)}
              t={t}
            />
          ) : null}
          {activeView === 'reset' && resetPreview !== null ? (
            <ResetView
              busy={busy}
              preview={resetPreview}
              prepared={preparedReset}
              onReset={() => void store.prepareReset(readCurrentCardManifest === undefined
                ? undefined
                : () => readCurrentCardManifest(inspection.currentCard.displayName))}
              t={t}
            />
          ) : null}
          {activeView === 'migrate' ? (
            <MigrateView
              busy={busy}
              inspection={inspection}
              sources={sources}
              onReview={(source) => {
                publishWorkshopMigrationHandoff({
                  sourceLabel: source.label,
                  packages: source.packages,
                  ...(source.switches && { switches: source.switches }),
                  bridgeSession: { releaseId: bridge.releaseId, generation: bridge.generation },
                });
                onNavigateToPreview?.();
              }}
              t={t}
            />
          ) : null}
          {activeView === 'global-reset' ? (
            <GlobalResetView
              busy={busy}
              onReset={() => void store.prepareGlobalReset()}
              prepared={pending?.intent.kind === 'global-reset' && 'characters' in pending.prepared.summary
                ? pending.prepared.summary
                : null}
              t={t}
            />
          ) : null}
        </div>
      )}
      <ConfirmDialog
        busy={operation.status === 'applying'}
        confirmLabel={t('confirm.apply')}
        description={pending === null ? '' : t('confirm.description', { summary: formatPreparedSummary(pending.prepared.summary, t) })}
        onConfirm={() => void store.apply()}
        onOpenChange={(open) => {
          if (!open) store.discardPrepared();
        }}
        open={pending !== null && pending.intent.kind === 'repair'}
        title={t('confirm.title')}
      />
      <HighRiskConfirmDialog
        busy={operation.status === 'applying'}
        onConfirm={() => void store.apply()}
        onOpenChange={(open) => { if (!open) store.discardPrepared(); }}
        open={pending !== null && pending.intent.kind === 'reset'}
        policy={{
          title: t('reset.confirmTitle'),
          confirmLabel: t('reset.confirm'),
          targetLabel: bridge.status === 'ready' ? bridge.releaseId : '',
          consequence: t('reset.consequence', { summary: pending === null ? '' : formatPreparedSummary(pending.prepared.summary, t) }),
          irreversibility: t('reset.irreversible'),
        }}
      >
        {preparedReset?.gaps === undefined ? null : <ResetGaps gaps={preparedReset.gaps} t={t} />}
        {plannedReset !== null && plannedReset.kept.length > 0 ? <KeptWorldbooks records={plannedReset.kept} t={t} /> : null}
      </HighRiskConfirmDialog>
      <HighRiskConfirmDialog
        busy={operation.status === 'applying'}
        onConfirm={() => void store.apply()}
        onOpenChange={(open) => { if (!open) store.discardPrepared(); }}
        open={pending !== null && pending.intent.kind === 'global-reset'}
        policy={{
          title: t('globalReset.confirmTitle'),
          confirmLabel: t('globalReset.confirm'),
          targetLabel: bridge.status === 'ready' ? bridge.releaseId : '',
          consequence: t('globalReset.consequence', {
            summary: pending === null ? '' : formatPreparedSummary(pending.prepared.summary, t),
          }),
          irreversibility: t('globalReset.irreversible'),
        }}
      />
      <HighRiskConfirmDialog
        busy={operation.status === 'applying'}
        onConfirm={() => void store.apply()}
        onOpenChange={(open) => {
          if (!open) store.discardPrepared();
        }}
        open={pending !== null && pending.intent.kind === 'delete'}
        policy={{
          title: t('delete.title'),
          confirmLabel: t('delete.confirm'),
          targetLabel: pending?.intent.kind === 'delete' ? pending.intent.worldbookName : '',
          consequence: t('delete.consequence', {
            summary: pending === null ? '' : formatPreparedSummary(pending.prepared.summary, t),
          }),
          irreversibility: t('delete.irreversible'),
        }}
      />
    </div>
  );
}

function characterLinkFailureText(
  diagnostic: WorkshopTavernInstallationRecordV1['diagnostic'],
  t: Translate,
): string {
  switch (diagnostic?.reason) {
    case 'host-operation-timeout': return t('coverage.linksTimeout');
    case 'host-capability-unavailable': return t('coverage.linksUnsupported');
    case 'character-response-invalid': return t('coverage.linksCharacterInvalid');
    case 'settings-response-invalid':
    case 'settings-json-invalid':
    case 'character-binding-record-duplicate':
    case 'character-bindings-invalid': return t('coverage.linksSettingsInvalid');
    case 'host-http-error': return diagnostic.providerStatus === undefined
      ? t('coverage.linksRequestFailed') : t('coverage.linksHttpFailed', { status: diagnostic.providerStatus });
    case 'host-request-failed': return t('coverage.linksRequestFailed');
    case 'host-json-invalid':
    case 'host-response-invalid': return t('coverage.linksResponseInvalid');
    case 'size-limit-exceeded': return t('coverage.linksLimit');
    default: return t('coverage.linksUnknown');
  }
}

function CoverageNotices({ inspection, busy, onRetry, onContinue, t }: Readonly<{
  inspection: WorkshopTavernInstallationInspectionV1;
  busy: boolean;
  onRetry(): void;
  onContinue?: () => void;
  t: Translate;
}>) {
  const { coverage, omittedRecordCount } = inspection;
  const diagnostic = inspection.records.find((record) => record.diagnostic?.field === 'worldbook-bindings')?.diagnostic;
  const unreadable = inspection.records.filter((record) => record.status === 'unreadable').length;
  const notes = [
    coverage.omittedWorldbookCount === 0 ? null : t('coverage.omittedWorldbooks', { count: coverage.omittedWorldbookCount }),
    unreadable === 0 ? null : t('coverage.unreadableWorldbooks', { count: unreadable }),
    coverage.characterLinks === 'all-cards' ? null : t('coverage.linksCurrentOnly'),
    coverage.characterLinks === 'all-cards' ? null : characterLinkFailureText(diagnostic, t),
    omittedRecordCount === 0 ? null : t('coverage.omittedRecords', { count: omittedRecordCount }),
  ].filter((note) => note !== null);
  if (notes.length === 0) return null;
  return (
    <Notice
      title={t('coverage.title')}
      label={t('coverage.title')}
      tone="warning"
      action={(
        <div className={styles.actions}>
          <Button disabled={busy} onClick={onRetry} size="sm" type="button" variant="outline">{t('refresh')}</Button>
          {onContinue === undefined ? null : (
            <Button disabled={busy} onClick={onContinue} size="sm" type="button">{t('coverage.continue')}</Button>
          )}
          {diagnostic === undefined ? null : (
            <CopyDiagnosticsButton report={formatWorkshopLocalPreviewFailureDetails([{ code: 'character-links-incomplete', ...diagnostic }])} />
          )}
        </div>
      )}
    >
      {notes.map((note) => <p key={note}>{note}</p>)}
      {onContinue ? <p>{t('coverage.canCopy')}</p> : null}
    </Notice>
  );
}

/** The lazily loaded section content, bound to the document's bridge. */
export function TavernMigrationSettingsContent({
  reportingAvailable,
  readCurrentCardManifest,
}: Readonly<{
  reportingAvailable: boolean;
  readCurrentCardManifest?: (cardName: string) => Promise<unknown>;
}>) {
  const [store] = useState(() => getBrowserWorkshopTavernMaintenanceStore(reportingAvailable));
  const auth = useWorkshopBrowserAuth();
  return (
    <TavernMigrationSection
      onNavigateToPreview={auth.closeDialog}
      readCurrentCardManifest={readCurrentCardManifest}
      store={store}
    />
  );
}
