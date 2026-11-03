'use client';

import { useLocale, useTranslations } from '@daoyuan/i18n/react';
import type {
  WorkshopTavernInstallationInspectionV1,
  WorkshopTavernInstallationRecordV1,
  WorkshopTavernInstallationStatusV1,
  WorkshopTavernMaintenanceRepairV1,
  WorkshopTavernMaintenanceSummaryV1,
} from '@daoyuan/domain/tavern';
import { RefreshCw } from 'lucide-react';
import { useEffect, useId, useMemo, useState, useSyncExternalStore, type ReactNode } from 'react';

import { publishWorkshopMigrationHandoff } from '@daoyuan/previewer/workshop/client/migration-handoff';
import { presentWorkshopTavernActionError } from '@daoyuan/previewer/workshop/client/tavern-action-error';
import { formatWorkshopLocalPreviewFailureDetails } from '@daoyuan/previewer/workshop/client/tavern-diagnostics';
import { Badge } from '@daoyuan/ui/badge';
import { Button } from '@daoyuan/ui/button';
import { CopyDiagnosticsButton } from '@daoyuan/ui/diagnostics';
import { LoadingIcon } from '@daoyuan/ui/loading-icon';
import { Notice } from '@daoyuan/ui/notice';
import { publicPageRoute } from '@daoyuan/workshop-client/navigation';
import { ConfirmDialog } from '@daoyuan/workshop-client/shell/ConfirmDialog';
import { HighRiskConfirmDialog } from '@daoyuan/workshop-client/shell/HighRiskConfirmDialog';
import { NavigationLink } from '@daoyuan/workshop-client/shell/NavigationLink';
import { useWorkshopBrowserAuth } from '@daoyuan/workshop-client/shell/useWorkshopBrowserAuth';

import {
  buildWorkshopDeleteRepairs,
  buildWorkshopDoctorModel,
  type WorkshopDoctorModel,
  type WorkshopDoctorOption,
} from './doctor-model';
import {
  getBrowserWorkshopTavernMaintenanceStore,
  type WorkshopMaintenanceIntent,
  type WorkshopMaintenanceState,
  type WorkshopMaintenanceStore,
} from './maintenance-store';
import { tavernMigrationMessages } from './messages';
import { buildWorkshopMigrationModel, type WorkshopMigrationSource } from './migration-model';
import styles from './tavern-migration.module.css';

type Translate = (
  key: keyof typeof tavernMigrationMessages.en,
  parameters?: Readonly<Record<string, string | number>>,
) => string;
type View = 'installations' | 'doctor' | 'migrate';

const VIEWS: readonly View[] = ['installations', 'doctor', 'migrate'];

const STATUS_VARIANTS = {
  bound: 'success',
  orphan: 'warning',
  detached: 'outline',
  dangling: 'warning',
  ambiguous: 'warning',
  invalid: 'destructive',
  unreadable: 'destructive',
} as const satisfies Record<WorkshopTavernInstallationStatusV1, string>;

function recordName(record: WorkshopTavernInstallationRecordV1, t: Translate): string {
  return record.nameTruncated ? `${record.worldbookName} ${t('nameTruncated')}` : record.worldbookName;
}

function ownerText(record: WorkshopTavernInstallationRecordV1, t: Translate): string {
  const { owner } = record;
  if (record.status === 'dangling') {
    return owner.relation === 'current'
      ? t('owner.danglingCurrent')
      : t('owner.danglingOther', { name: owner.displayName ?? '?' });
  }
  switch (owner.relation) {
    case 'current': return t('owner.current', { name: owner.displayName ?? '' });
    case 'other': return owner.displayName === null ? t('owner.otherUnnamed') : t('owner.other', { name: owner.displayName });
    case 'missing': return t('owner.missing');
    case 'unknown': return t('owner.unknown');
    case 'none': return t('owner.none');
  }
}

function formatSummary(summary: WorkshopTavernMaintenanceSummaryV1, t: Translate): string {
  return (['bind', 'unbind', 'detach', 'delete'] as const)
    .filter((op) => summary[op] > 0)
    .map((op) => t(`summary.${op}`, { count: summary[op] }))
    .join(t('summary.separator'));
}

function isBusy(state: WorkshopMaintenanceState): boolean {
  return state.operation.status !== 'idle';
}

function RecordPackages({ record, t }: Readonly<{ record: WorkshopTavernInstallationRecordV1; t: Translate }>) {
  if (record.status === 'dangling') return null;
  if (record.installation === null) return <p className={styles.muted}>{t('noInstallation')}</p>;
  if (record.installation.packages.length === 0) return null;
  return (
    <ul aria-label={t('packages')} className={styles.list}>
      {record.installation.packages.map((item) => (
        <li key={item.packageId}>
          {item.displayName} {item.version}
          {item.installationOwnership === 'automatic' ? ` · ${t('automatic')}` : null}
        </li>
      ))}
    </ul>
  );
}

function InstallationRecord({
  record,
  current,
  t,
  children,
}: Readonly<{
  record: WorkshopTavernInstallationRecordV1;
  current: boolean;
  t: Translate;
  children?: ReactNode;
}>) {
  return (
    <li className={styles.record}>
      <div className={styles.recordHead}>
        <strong className={styles.recordName}>{recordName(record, t)}</strong>
        <Badge variant={STATUS_VARIANTS[record.status]}>{t(`status.${record.status}`)}</Badge>
        {current ? <Badge variant="info">{t('currentCard')}</Badge> : null}
      </div>
      <p className={styles.muted}>
        {ownerText(record, t)}
        {record.owner.linkingCardCount > 1 ? ` · ${t('linkingCards', { count: record.owner.linkingCardCount })}` : null}
      </p>
      {record.reasons.length > 0 ? (
        <ul className={styles.list}>
          {record.reasons.map((reason) => <li key={reason}>{t(`reason.${reason}`)}</li>)}
        </ul>
      ) : null}
      <RecordPackages record={record} t={t} />
      {record.status === 'unreadable' && record.diagnostic !== undefined ? (
        <div className={styles.recordActions}>
          <span className={styles.muted}>{t('unreadableDiagnostic')}</span>
          <CopyDiagnosticsButton report={formatWorkshopLocalPreviewFailureDetails([{
            code: 'worldbook-unreadable',
            ...record.diagnostic,
          }])}
          />
        </div>
      ) : null}
      {children}
    </li>
  );
}

function CoverageNotices({ inspection, t }: Readonly<{ inspection: WorkshopTavernInstallationInspectionV1; t: Translate }>) {
  const { coverage, omittedRecordCount } = inspection;
  const notes = [
    coverage.worldbooksComplete ? null : t('coverage.omittedWorldbooks', { count: coverage.omittedWorldbookCount }),
    coverage.characterLinks === 'all-cards' ? null : t('coverage.linksCurrentOnly'),
    omittedRecordCount === 0 ? null : t('coverage.omittedRecords', { count: omittedRecordCount }),
  ].filter((note) => note !== null);
  if (notes.length === 0) return null;
  return (
    <Notice tone="warning">
      {notes.map((note) => <p key={note}>{note}</p>)}
    </Notice>
  );
}

function InstallationsView({ inspection, t }: Readonly<{ inspection: WorkshopTavernInstallationInspectionV1; t: Translate }>) {
  if (inspection.records.length === 0) return <p className="c-empty-note">{t('empty')}</p>;
  return (
    <ul className={styles.records}>
      {inspection.records.map((record) => (
        <InstallationRecord
          key={record.handle}
          record={record}
          current={record.handle === inspection.currentCard.managedHandle}
          t={t}
        />
      ))}
    </ul>
  );
}

function DoctorView({
  inspection,
  doctor,
  busy,
  onRepair,
  onDelete,
  t,
}: Readonly<{
  inspection: WorkshopTavernInstallationInspectionV1;
  doctor: WorkshopDoctorModel;
  busy: boolean;
  onRepair(option: WorkshopDoctorOption): void;
  onDelete(record: WorkshopTavernInstallationRecordV1): void;
  t: Translate;
}>) {
  const keepOptions = doctor.options.filter(({ kind }) => kind === 'keep');
  const single = doctor.options.find(({ kind }) => kind !== 'keep');
  return (
    <div className={styles.panel}>
      <p className={styles.groupTitle}>{t('doctor.currentCard', { name: inspection.currentCard.displayName })}</p>
      {doctor.healthy ? <p className={styles.muted}>{t('doctor.healthy')}</p> : null}
      {doctor.strayLinks.length > 0 ? (
        <section className={styles.group} aria-label={t('doctor.strayLinks')}>
          <h3 className={styles.groupTitle}>{t('doctor.strayLinks')}</h3>
          <ul className={styles.records}>
            {doctor.strayLinks.map((record) => (
              <InstallationRecord key={record.handle} record={record} current={false} t={t} />
            ))}
          </ul>
        </section>
      ) : null}
      {doctor.brokenClaims.length > 0 ? (
        <section className={styles.group} aria-label={t('doctor.brokenClaims')}>
          <h3 className={styles.groupTitle}>{t('doctor.brokenClaims')}</h3>
          <ul className={styles.records}>
            {doctor.brokenClaims.map((record) => (
              <InstallationRecord key={record.handle} record={record} current={false} t={t} />
            ))}
          </ul>
        </section>
      ) : null}
      {single ? (
        <section className={styles.group} aria-label={single.kind === 'reconnect' ? t('doctor.reconnect') : t('doctor.removeLinks')}>
          <h3 className={styles.groupTitle}>
            {single.kind === 'reconnect' ? t('doctor.reconnect') : t('doctor.removeLinks')}
          </h3>
          {single.kind === 'reconnect' && single.keep !== null ? (
            <p className={styles.muted}>
              {t('doctor.reconnectDescription', {
                name: single.keep.worldbookName,
                links: doctor.strayLinks.length === 0
                  ? ''
                  : t('doctor.reconnectLinks', { count: doctor.strayLinks.length }),
              })}
            </p>
          ) : doctor.strayLinks.length > 0 ? (
            <p className={styles.muted}>{t('doctor.removeLinksDescription', { count: doctor.strayLinks.length })}</p>
          ) : null}
          {doctor.brokenClaims.length > 0 ? (
            <p className={styles.muted}>{t('doctor.releaseClaimsDescription', { count: doctor.brokenClaims.length })}</p>
          ) : null}
          {single.repairs === null ? <p className={styles.muted}>{t('doctor.optionUnavailable')}</p> : null}
          <div className={styles.recordActions}>
            <Button type="button" disabled={busy || single.repairs === null} onClick={() => onRepair(single)}>
              {single.kind === 'reconnect' ? t('doctor.reconnect') : t('doctor.removeLinks')}
            </Button>
          </div>
        </section>
      ) : null}
      {keepOptions.length > 0 ? (
        <section className={styles.group} aria-label={t('doctor.chooseTitle')}>
          <h3 className={styles.groupTitle}>{t('doctor.chooseTitle')}</h3>
          <p className={styles.muted}>{t('doctor.chooseDescription')}</p>
          <ul className={styles.records}>
            {keepOptions.map((option) => option.keep === null ? null : (
              <InstallationRecord key={option.keep.handle} record={option.keep} current={false} t={t}>
                {option.repairs === null ? <p className={styles.muted}>{t('doctor.optionUnavailable')}</p> : null}
                <div className={styles.recordActions}>
                  <Button
                    aria-label={t('doctor.keepLabel', { name: option.keep.worldbookName })}
                    disabled={busy || option.repairs === null}
                    onClick={() => onRepair(option)}
                    size="sm"
                    type="button"
                  >
                    {t('doctor.keep')}
                  </Button>
                </div>
              </InstallationRecord>
            ))}
          </ul>
        </section>
      ) : null}
      {doctor.unrepairable.length > 0 ? (
        <section className={styles.group} aria-label={t('doctor.unrepairable')}>
          <h3 className={styles.groupTitle}>{t('doctor.unrepairable')}</h3>
          <ul className={styles.records}>
            {doctor.unrepairable.map((record) => (
              <InstallationRecord key={record.handle} record={record} current={false} t={t}>
                <p className={styles.muted}>
                  {record.reasons.includes('primary-link') ? t('doctor.unrepairablePrimary') : t('doctor.unrepairableOther')}
                </p>
              </InstallationRecord>
            ))}
          </ul>
        </section>
      ) : null}
      <p className={styles.muted}>{t('doctor.otherCards')}</p>
      <section className={styles.group} aria-label={t('doctor.deleteTitle')}>
        <h3 className={styles.groupTitle}>{t('doctor.deleteTitle')}</h3>
        <p className={styles.muted}>{t('doctor.deleteDescription')}</p>
        {doctor.deletable.length === 0 ? <p className="c-empty-note">{t('doctor.noDeletable')}</p> : (
          <ul className={styles.records}>
            {doctor.deletable.map((record) => {
              const repairs = buildWorkshopDeleteRepairs(inspection, record.handle);
              return (
                <InstallationRecord
                  key={record.handle}
                  record={record}
                  current={record.handle === inspection.currentCard.managedHandle}
                  t={t}
                >
                  {repairs === null ? (
                    <p className={styles.muted}>
                      {doctor.claimants.length > 1 ? t('doctor.deleteNeedsChoice') : t('doctor.optionUnavailable')}
                    </p>
                  ) : null}
                  <div className={styles.recordActions}>
                    <Button
                      aria-label={t('doctor.deleteLabel', { name: record.worldbookName })}
                      disabled={busy || repairs === null}
                      onClick={() => onDelete(record)}
                      size="sm"
                      type="button"
                      variant="destructive"
                    >
                      {t('doctor.delete')}
                    </Button>
                  </div>
                </InstallationRecord>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
}

function MigrateView({
  sources,
  blocked,
  busy,
  onReview,
  t,
}: Readonly<{
  sources: readonly WorkshopMigrationSource[];
  blocked: 'current-installation' | 'doctor-open' | null;
  busy: boolean;
  onReview(source: WorkshopMigrationSource): void;
  t: Translate;
}>) {
  const name = useId();
  const [selected, setSelected] = useState<string | null>(null);
  const source = sources.find(({ record }) => record.handle === selected) ?? null;
  return (
    <div className={styles.panel}>
      <h3 className={styles.groupTitle}>{t('migrate.title')}</h3>
      <p className={styles.muted}>{t('migrate.description')}</p>
      {blocked === 'doctor-open' ? <Notice tone="warning">{t('migrate.blockedDoctor')}</Notice> : null}
      {blocked === 'current-installation' ? <Notice tone="info">{t('migrate.blockedInstallation')}</Notice> : null}
      {blocked === null && sources.length === 0 ? <p className="c-empty-note">{t('migrate.noSources')}</p> : null}
      {sources.length > 0 ? (
        <fieldset className={styles.group}>
          <legend className={styles.groupTitle}>{t('migrate.source')}</legend>
          <ul className={styles.records}>
            {sources.map((item) => (
              <li className={styles.record} key={item.record.handle}>
                <label className={styles.choice}>
                  <input
                    checked={selected === item.record.handle}
                    disabled={busy}
                    name={name}
                    onChange={() => setSelected(item.record.handle)}
                    type="radio"
                    value={item.record.handle}
                  />
                  <span>
                    <strong className={styles.recordName}>{item.label}</strong>
                    <span className={styles.muted}>
                      {' · '}{recordName(item.record, t)}{' · '}{t('migrate.sourceSummary', { count: item.packages.length })}
                    </span>
                  </span>
                </label>
                <ul aria-label={t('packages')} className={styles.list}>
                  {item.packages.map((pkg) => <li key={pkg.packageId}>{pkg.displayName} {pkg.version}</li>)}
                </ul>
              </li>
            ))}
          </ul>
        </fieldset>
      ) : null}
      {sources.length > 0 ? (
        <div className={styles.recordActions}>
          {source === null || busy ? (
            <Button disabled type="button">{t('migrate.review')}</Button>
          ) : (
            <Button asChild>
              <NavigationLink
                href={publicPageRoute('/workshop/configurations')}
                onClick={() => onReview(source)}
              >
                {t('migrate.review')}
              </NavigationLink>
            </Button>
          )}
        </div>
      ) : null}
    </div>
  );
}

function phaseText(state: WorkshopMaintenanceState, t: Translate): string | null {
  const { operation } = state;
  switch (operation.status) {
    case 'inspecting': return t('inspecting');
    case 'preparing': return t('phase.preparing');
    case 'applying': return t(`phase.${operation.phase ?? 'preflight'}`);
    default: return null;
  }
}

/** The Settings › Migration content for one maintenance store. */
export function TavernMigrationSection({
  store,
  onNavigateToPreview,
}: Readonly<{
  store: WorkshopMaintenanceStore;
  /** Called after a migration was handed to Local Preview, before navigation. */
  onNavigateToPreview?: () => void;
}>) {
  const t = useTranslations(tavernMigrationMessages);
  const { locale } = useLocale();
  const state = useSyncExternalStore(store.subscribe, store.getSnapshot, store.getSnapshot);
  const [view, setView] = useState<View>('installations');
  const { bridge, inspection, operation, failure } = state;
  const supported = bridge.status === 'ready' && bridge.installationMaintenance === true;
  const busy = isBusy(state);

  useEffect(() => {
    store.activate();
  }, [store]);

  useEffect(() => {
    if (supported && inspection === null && operation.status === 'idle' && failure === null) {
      void store.inspect();
    }
  }, [failure, inspection, operation.status, store, supported]);

  const doctor = useMemo(() => (inspection === null ? null : buildWorkshopDoctorModel(inspection)), [inspection]);
  const migration = useMemo(() => (
    inspection === null || doctor === null ? null : buildWorkshopMigrationModel(inspection, doctor)
  ), [doctor, inspection]);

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
  const progress = phaseText(state, t);

  return (
    <div className={styles.section}>
      <div className={styles.toolbar}>
        <div aria-label={t('views')} className="c-segmented" role="group">
          {VIEWS.map((item) => (
            <button
              aria-pressed={view === item}
              className="c-segmented__item"
              key={item}
              onClick={() => setView(item)}
              type="button"
            >
              {t(`view.${item}`)}
            </button>
          ))}
        </div>
        <Button disabled={busy} onClick={() => void store.inspect()} size="sm" type="button" variant="outline">
          {operation.status === 'inspecting'
            ? <LoadingIcon data-icon="inline-start" />
            : <RefreshCw aria-hidden="true" data-icon="inline-start" />}
          {t('refresh')}
        </Button>
      </div>
      {progress !== null ? <p className={styles.muted} role="status">{progress}</p> : null}
      {failure !== null ? (
        <Notice
          action={<CopyDiagnosticsButton report={formatWorkshopLocalPreviewFailureDetails([failure.diagnostic])} />}
          onDismiss={store.dismissFailure}
          role="alert"
          title={t('failureTitle')}
          tone="error"
        >
          {presentWorkshopTavernActionError(failure.action, failure.error, locale)}
        </Notice>
      ) : null}
      {state.completed !== null ? <Notice role="status" tone="info">{t('completed')}</Notice> : null}
      {inspection === null ? (
        operation.status === 'inspecting' ? null : (
          <div className={styles.recordActions}>
            <p className={styles.muted}>{t('notInspected')}</p>
            <Button disabled={busy} onClick={() => void store.inspect()} size="sm" type="button">{t('inspect')}</Button>
          </div>
        )
      ) : (
        <>
          <CoverageNotices inspection={inspection} t={t} />
          {view === 'installations' ? <InstallationsView inspection={inspection} t={t} /> : null}
          {view === 'doctor' && doctor !== null ? (
            <DoctorView
              busy={busy}
              doctor={doctor}
              inspection={inspection}
              onDelete={(record) => prepare(
                { kind: 'delete', handle: record.handle, worldbookName: record.worldbookName },
                buildWorkshopDeleteRepairs(inspection, record.handle),
              )}
              onRepair={(option) => prepare({ kind: 'repair', keepHandle: option.keep?.handle ?? null }, option.repairs)}
              t={t}
            />
          ) : null}
          {view === 'migrate' && migration !== null ? (
            <MigrateView
              blocked={migration.blocked}
              busy={busy}
              onReview={(source) => {
                if (bridge.status !== 'ready') return;
                publishWorkshopMigrationHandoff({
                  sourceLabel: source.label,
                  packages: source.packages.map(({ packageId, displayName }) => ({ packageId, displayName })),
                  bridgeReleaseId: bridge.releaseId,
                  bridgeGeneration: bridge.generation,
                });
                onNavigateToPreview?.();
              }}
              sources={migration.sources}
              t={t}
            />
          ) : null}
        </>
      )}
      <ConfirmDialog
        busy={operation.status === 'applying'}
        confirmLabel={t('confirm.apply')}
        description={pending === null ? '' : t('confirm.description', { summary: formatSummary(pending.prepared.summary, t) })}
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
        onOpenChange={(open) => {
          if (!open) store.discardPrepared();
        }}
        open={pending !== null && pending.intent.kind === 'delete'}
        policy={{
          title: t('delete.title'),
          confirmLabel: t('delete.confirm'),
          targetLabel: pending?.intent.kind === 'delete' ? pending.intent.worldbookName : '',
          consequence: t('delete.consequence', {
            summary: pending === null ? '' : formatSummary(pending.prepared.summary, t),
          }),
          irreversibility: t('delete.irreversible'),
        }}
      />
    </div>
  );
}

/** The lazily loaded section content, bound to the document's bridge. */
export function TavernMigrationSettingsContent({ reportingAvailable }: Readonly<{ reportingAvailable: boolean }>) {
  const [store] = useState(() => getBrowserWorkshopTavernMaintenanceStore(reportingAvailable));
  const auth = useWorkshopBrowserAuth();
  return <TavernMigrationSection onNavigateToPreview={auth.closeDialog} store={store} />;
}
