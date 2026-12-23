'use client';
import { localizeMigrationError, messages } from "./messages";
import { useLocale, useTranslations } from '@daoyuan/i18n/react';

import { Textarea } from '@daoyuan/ui/textarea';
import { ArrowRight, CheckCircle2, Copy, RotateCcw, X } from 'lucide-react';
import * as Effect from 'effect/Effect';
import { useLayoutEffect, useMemo, useRef, useState } from 'react';

import { portStep } from '@daoyuan/effect-kit/ports';
import { fork, runPromise } from '@daoyuan/effect-kit/run';
import { MIGRATION_DISMISS_SESSION_KEY, MIGRATION_STARTED_STORAGE_KEY, buildMigrationCode, buildMigrationImportUrl, isConfiguredLegacyOrigin, sanitizeReturnToPath } from '@/features/preferences/migration/preference-migration';
import { decodeMigrationDismissedMarker, decodeMigrationTimestampMarker, encodeMigrationDismissedMarker, encodeMigrationTimestampMarker } from '@/features/preferences/migration/storage-codecs';
import { normalizeOrigin } from '@daoyuan/http/origins';
import { Button } from '@daoyuan/ui/button';
import { writeClipboardText } from '@daoyuan/ui/clipboard';
import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';

type DomainMigrationRuntime = {
  canonicalOrigin: string | undefined;
  currentOrigin: string;
  legacyOrigins: string | undefined;
  returnPath: string;
  getReturnPath?: () => string;
};

type DomainMigrationBannerContentProps = DomainMigrationRuntime & {
  navigate?: (url: string) => void;
  writeClipboard?: (text: string) => Promise<void>;
};

type DomainMigrationBannerMessage =
  | { text: string }
  | { code: string }
  | {
    href: string;
    label: string;
    prefix: string;
    suffix: string;
  };

function getWindowReturnPath(): string {
  return typeof window === 'undefined' ? '/' : `${window.location.pathname}${window.location.search}`;
}

function getMigrationStarted(): boolean {
  try {
    const raw = window.localStorage.getItem(MIGRATION_STARTED_STORAGE_KEY);
    if (raw === null) return false;
    const startedAt = decodeMigrationTimestampMarker(raw);
    if (startedAt === undefined) {
      window.localStorage.removeItem(MIGRATION_STARTED_STORAGE_KEY);
      return false;
    }
    const normalized = encodeMigrationTimestampMarker(startedAt);
    if (raw !== normalized) window.localStorage.setItem(MIGRATION_STARTED_STORAGE_KEY, normalized);
    return true;
  } catch {
    // Refused storage keeps no marker, so the migration reads as not started.
    return false;
  }
}

function markMigrationStarted(): void {
  try {
    window.localStorage.setItem(
      MIGRATION_STARTED_STORAGE_KEY,
      encodeMigrationTimestampMarker(new Date().toISOString()),
    );
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- The marker is advisory. Failed writes should not block migration export.
  } catch {}
}

function writeSessionDismissed(): void {
  try {
    window.sessionStorage.setItem(MIGRATION_DISMISS_SESSION_KEY, encodeMigrationDismissedMarker());
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- A failed dismissal write only means the banner may show again.
  } catch {}
}

function readSessionDismissed(): boolean {
  try {
    const raw = window.sessionStorage.getItem(MIGRATION_DISMISS_SESSION_KEY);
    if (raw === null) return false;
    const dismissed = decodeMigrationDismissedMarker(raw);
    if (dismissed === undefined) {
      window.sessionStorage.removeItem(MIGRATION_DISMISS_SESSION_KEY);
      return false;
    }
    const normalized = encodeMigrationDismissedMarker();
    if (raw !== normalized) window.sessionStorage.setItem(MIGRATION_DISMISS_SESSION_KEY, normalized);
    return dismissed;
  } catch {
    // Refused storage keeps no dismissal, so the banner shows.
    return false;
  }
}

function buildManualImportInstructionUrl(canonicalOrigin: string | undefined): string | undefined {
  const normalizedOrigin = normalizeOrigin(canonicalOrigin);
  return normalizedOrigin ? `${normalizedOrigin}/migrate` : undefined;
}

function buildManualImportMessage(
  canonicalOrigin: string | undefined,
  prefix: string,
  suffix: string,
  fallbackText: string,
): DomainMigrationBannerMessage {
  const manualImportUrl = buildManualImportInstructionUrl(canonicalOrigin);

  return manualImportUrl
    ? {
      prefix,
      href: manualImportUrl,
      label: manualImportUrl,
      suffix,
    }
    : { text: fallbackText };
}

export function DomainMigrationBannerContent({
  canonicalOrigin,
  currentOrigin,
  getReturnPath,
  legacyOrigins,
  returnPath,
  navigate = (url) => window.location.assign(url),
  writeClipboard = (text) => runPromise(Effect.gen(function* () {
    const result = yield* portStep(() => writeClipboardText(text, { operation: 'copy-migration-code' }));
    if (!result.ok) return yield* Effect.fail(new Error(`Clipboard write failed: ${result.reason}`));
  })),
}: DomainMigrationBannerContentProps) {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const {
    favoriteList,
    defaultVersion,
    isFavoriteListHydrated,
    isVersionHydrated,
  } = useUserPreferences();
  const [isDismissed, setIsDismissed] = useState(false);
  // Dismissing plays a short exit first and unmounts the banner when it ends. Without a running exit (reduced
  // motion, or no Web Animations support) the banner goes at once.
  const [isLeaving, setIsLeaving] = useState(false);
  const bannerRef = useRef<HTMLElement>(null);
  const [hasStarted, setHasStarted] = useState(false);
  const [message, setMessage] = useState<DomainMigrationBannerMessage | null>(null);
  const [manualCode, setManualCode] = useState<string | null>(null);

  const isLegacyOrigin = useMemo(
    () => isConfiguredLegacyOrigin(currentOrigin, legacyOrigins),
    [currentOrigin, legacyOrigins],
  );

  useLayoutEffect(() => {
    if (!isLeaving) return;
    const animations = bannerRef.current?.getAnimations?.() ?? [];
    if (animations.length === 0) {
      setIsDismissed(true);
      return;
    }
    // A cancelled exit animation still ends the exit.
    const leaving = fork(Effect.forEach(animations, (animation) => Effect.ignore(portStep(() => animation.finished)), {
      concurrency: 'unbounded',
      discard: true,
    }).pipe(Effect.andThen(Effect.sync(() => setIsDismissed(true)))));
    return () => {
      leaving.interruptUnsafe();
    };
  }, [isLeaving]);

  const isSessionDismissed = isDismissed || (isLegacyOrigin && !isLeaving && readSessionDismissed());
  const hasStartedMigration = hasStarted || (isLegacyOrigin && getMigrationStarted());

  if (!isLegacyOrigin || isSessionDismissed || !isFavoriteListHydrated || !isVersionHydrated) {
    return null;
  }

  const hasFavorites = favoriteList.length > 0;
  const hasMigratableData = hasFavorites;
  const getSafeReturnPath = () => sanitizeReturnToPath(getReturnPath ? getReturnPath() : returnPath);
  const title = hasStartedMigration
    ? t('continueOnNewDomain')
    : hasMigratableData
      ? t('migrateFavoritesVersion')
      : t('switchToNewDomain');
  const migrationMeta = hasFavorites
    ? t('localFavoritesCount', { p0: favoriteList.length })
    : t('fullCatalogAvailable');
  const body = hasStartedMigration
    ? hasFavorites
      ? t('oldDomainMigrationAvailable')
      : t('oldDomainAvailable')
    : hasFavorites
      ? t('favoritesNeedMigration', { p0: favoriteList.length })
      : t('oldDomainSuggestion');

  function goToCanonicalSite() {
    const safeReturnPath = getSafeReturnPath();
    const canonicalSite = normalizeOrigin(canonicalOrigin);
    if (!canonicalSite) {
      setMessage({ text: t('migrationDomainMissing') });
      return;
    }

    navigate(`${canonicalSite}${safeReturnPath}`);
  }

  function buildCodeForCurrentPreferences(): string | undefined {
    const safeReturnPath = getSafeReturnPath();
    const result = buildMigrationCode({
      favorites: favoriteList,
      defaultVersion: hasMigratableData ? defaultVersion : undefined,
      returnTo: safeReturnPath,
    });

    if (!result.ok) {
      setMessage({ code: result.code });
      setManualCode(null);
      return undefined;
    }

    return result.value;
  }

  function exportAndNavigate() {
    const code = buildCodeForCurrentPreferences();
    if (!code) return;

    const destination = buildMigrationImportUrl(canonicalOrigin ?? '', code);
    if (!destination.ok) {
      setMessage({ code: destination.code });
      return;
    }

    markMigrationStarted();
    setHasStarted(true);
    navigate(destination.value);
  }

  function copyMigrationCode(): Promise<void> {
    return runPromise(Effect.gen(function* () {
      const code = buildCodeForCurrentPreferences();
      if (!code) return;

      yield* portStep(() => writeClipboard(code)).pipe(
        Effect.match({
          onSuccess: () => {
            setManualCode(null);
            setMessage(buildManualImportMessage(
              canonicalOrigin,
              t('migrationCodeCopiedPrefix'),
              t('migrationPasteSuffix'),
              t('migrationCodeCopied'),
            ));
          },
          // A browser may refuse the clipboard; the code is then shown to copy by hand.
          onFailure: () => {
            setManualCode(code);
            setMessage(buildManualImportMessage(
              canonicalOrigin,
              t('migrationManualCopyPrefix'),
              t('migrationPasteSuffix'),
              t('migrationManualCopy'),
            ));
          },
        }),
      );
    }));
  }

  function handlePrimaryAction() {
    if (hasMigratableData && !hasStartedMigration) {
      exportAndNavigate();
      return;
    }

    goToCanonicalSite();
  }

  function dismissForSession() {
    writeSessionDismissed();
    setIsLeaving(true);
  }

  return (
    <aside
      ref={bannerRef}
      className={isLeaving ? 'c-domain-migration-banner is-leaving' : 'c-domain-migration-banner'}
      aria-label={t('oldDomainMigrationNotice')}
    >
      <div className="c-domain-migration-banner__content">
        <div className="c-domain-migration-banner__copy">
          <div className="c-domain-migration-banner__meta">
            <span className="c-domain-migration-banner__eyebrow">{t('oldDomain')}</span>
            <span className="c-domain-migration-banner__metric">{migrationMeta}</span>
          </div>
          <p className="c-domain-migration-banner__title">{title}</p>
          <p className="c-domain-migration-banner__body">{body}</p>
          {message ? (
            <p className="c-domain-migration-banner__message" role="status">
              {'href' in message ? (
                <>
                  {message.prefix}
                  <a className="c-domain-migration-banner__manual-link" href={message.href}>
                    {message.label}
                  </a>
                  {message.suffix}
                </>
              ) : 'code' in message ? localizeMigrationError(message.code, locale) : message.text}
            </p>
          ) : null}
        </div>
        <div className="c-domain-migration-banner__actions" role="group" aria-label={t('migrationActions')}>
          <Button type="button" size="sm" onClick={handlePrimaryAction}>
            {hasMigratableData && !hasStartedMigration ? t('migrateAndVisit') : t('visitNewSite')}
            <ArrowRight aria-hidden data-icon="inline-end" />
          </Button>
          {hasStartedMigration && hasMigratableData ? (
            <Button type="button" variant="outline" size="sm" onClick={exportAndNavigate}>
              <RotateCcw aria-hidden data-icon="inline-start" />
              {t('migrateFavoritesAgain')}</Button>
          ) : null}
          {hasMigratableData ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              onClick={() => {
                void copyMigrationCode();
              }}
            >
              <Copy aria-hidden data-icon="inline-start" />
              {t('copyMigrationCode')}</Button>
          ) : null}
          <Button type="button" variant="ghost" size="icon-sm" aria-label={t('later')} onClick={dismissForSession}>
            <X aria-hidden />
          </Button>
        </div>
      </div>
      {manualCode ? (
        <div className="c-domain-migration-banner__manual">
          <CheckCircle2 aria-hidden />
          <Textarea
            readOnly
            value={manualCode}
            aria-label={t('migrationCode')}
            className="c-domain-migration-banner__manual-code"
          />
        </div>
      ) : null}
    </aside>
  );
}

export function DomainMigrationBanner() {
  return (
    <DomainMigrationBannerContent
      canonicalOrigin={process.env.NEXT_PUBLIC_CANONICAL_ORIGIN}
      currentOrigin={typeof window === 'undefined' ? '' : window.location.origin}
      getReturnPath={getWindowReturnPath}
      legacyOrigins={process.env.NEXT_PUBLIC_LEGACY_ORIGINS}
      returnPath="/"
    />
  );
}
