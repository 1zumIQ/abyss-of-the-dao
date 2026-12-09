'use client';
import { localizeMigrationError, messages } from "./messages";
import { useLocale, useTranslations } from '@daoyuan/i18n/react';

import { Textarea } from '@daoyuan/ui/textarea';
import { AlertCircle, ArrowRight, ClipboardPaste } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import * as Effect from 'effect/Effect';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { useScopedEffect } from '@daoyuan/effect-kit/react';
import { MIGRATION_IMPORTED_STORAGE_KEY, decodeMigrationCode, sanitizeReturnToPath } from '@/features/preferences/migration/preference-migration';
import { encodeMigrationTimestampMarker } from '@/features/preferences/migration/storage-codecs';
import { Button } from '@daoyuan/ui/button';
import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';

type ImportSuccess = {
  favoriteCount: number;
  defaultVersionImported: boolean;
  returnTo: string;
};

const MIGRATION_SUCCESS_AUTO_NAVIGATE_DELAY_SECONDS = 10;

function readHashImportCode(): string | null {
  if (typeof window === 'undefined' || !window.location.hash) return null;
  const params = new URLSearchParams(window.location.hash.slice(1));
  return params.get('import');
}

function clearHash() {
  if (typeof window === 'undefined' || !window.location.hash) return;
  window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
}

function writeImportMarker() {
  try {
    window.localStorage.setItem(
      MIGRATION_IMPORTED_STORAGE_KEY,
      encodeMigrationTimestampMarker(new Date().toISOString()),
    );
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Best effort only: the marker must not fail an otherwise successful import.
  } catch {}
}

export function DomainMigrationImport() {
  const t = useTranslations(messages);
  const { locale } = useLocale();
  const router = useRouter();
  const {
    isFavoriteListHydrated,
    isVersionHydrated,
    mergeImportedPreferences,
  } = useUserPreferences();
  const [manualCode, setManualCode] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<ImportSuccess | null>(null);
  const [remainingSeconds, setRemainingSeconds] = useState(MIGRATION_SUCCESS_AUTO_NAVIGATE_DELAY_SECONDS);
  const [isImporting, setIsImporting] = useState(false);
  // Whether the success countdown still leads to the return path; entering now ends it.
  const [autoNavigating, setAutoNavigating] = useState(false);
  const processedHashRef = useRef<string | null>(null);
  const isHydrated = isFavoriteListHydrated && isVersionHydrated;

  const navigateToReturnPath = useCallback((returnTo: string) => {
    router.replace(returnTo as Route);
  }, [router]);

  // The countdown navigates with the router of the moment it ends, and a new router does not restart it.
  const navigateRef = useRef(navigateToReturnPath);
  useEffect(() => {
    navigateRef.current = navigateToReturnPath;
  }, [navigateToReturnPath]);

  // A second success restarts the countdown; unmounting or entering now interrupts it.
  useScopedEffect(() => {
    if (success === null || !autoNavigating) return undefined;
    return Effect.gen(function* () {
      for (let elapsed = 1; elapsed <= MIGRATION_SUCCESS_AUTO_NAVIGATE_DELAY_SECONDS; elapsed += 1) {
        yield* Effect.sleep('1 second');
        setRemainingSeconds(MIGRATION_SUCCESS_AUTO_NAVIGATE_DELAY_SECONDS - elapsed);
      }
      setAutoNavigating(false);
      navigateRef.current(success.returnTo);
    });
  }, [autoNavigating, success]);

  const importCode = useCallback((code: string) => {
    const normalizedCode = code.trim();
    if (!normalizedCode) {
      setError('enter_migration_code');
      setSuccess(null);
      return;
    }

    setIsImporting(true);
    setError(null);

    const decoded = decodeMigrationCode(normalizedCode);
    clearHash();

    if (!decoded.ok) {
      setIsImporting(false);
      setSuccess(null);
      setError(decoded.code);
      return;
    }

    const persistence = mergeImportedPreferences({
      favorites: decoded.value.favorites,
      defaultVersion: decoded.value.defaultVersion,
    });

    if (!persistence.ok) {
      setIsImporting(false);
      setSuccess(null);
      setError(persistence.code);
      return;
    }

    writeImportMarker();

    const returnTo = sanitizeReturnToPath(decoded.value.returnTo);
    const nextSuccess = {
      favoriteCount: decoded.value.favorites.length,
      defaultVersionImported: Boolean(decoded.value.defaultVersion),
      returnTo,
    };

    setSuccess(nextSuccess);
    setRemainingSeconds(MIGRATION_SUCCESS_AUTO_NAVIGATE_DELAY_SECONDS);
    setManualCode('');
    setIsImporting(false);
    setAutoNavigating(true);
  }, [mergeImportedPreferences]);

  useEffect(() => {
    if (!isHydrated) return;

    const hashCode = readHashImportCode();
    if (!hashCode || processedHashRef.current === hashCode) return;

    processedHashRef.current = hashCode;
    importCode(hashCode);
  }, [importCode, isHydrated]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    importCode(manualCode);
  }

  function enterNow() {
    if (!success) return;
    setAutoNavigating(false);
    navigateToReturnPath(success.returnTo);
  }

  return (
    <main className={success ? 'c-domain-migration-import c-domain-migration-import--has-success' : 'c-domain-migration-import'}>
      <section className="c-domain-migration-import__panel" aria-labelledby="domain-migration-title">
        <div className="c-domain-migration-import__header">
          <h1 id="domain-migration-title">{success ? t('migrationComplete') : t('importOldDomainFavorites')}</h1>
          {!success ? (
            <p className="c-domain-migration-import__intro">
              {t('automaticMigrationDescription')}</p>
          ) : null}
        </div>

        {error ? (
          <div className="c-domain-migration-import__error" role="alert">
            <AlertCircle aria-hidden />
            <p>{localizeMigrationError(error, locale)}</p>
          </div>
        ) : null}

        {!success ? (
          <section className="c-domain-migration-import__manual" aria-labelledby="domain-migration-manual-title">
            <div className="c-domain-migration-import__section-head">
              <ClipboardPaste aria-hidden />
              <div>
                <h2 id="domain-migration-manual-title">{t('manualImport')}</h2>
                <p>{t('manualMigrationHelp')}</p>
              </div>
            </div>
            <form className="c-domain-migration-import__form" onSubmit={handleSubmit}>
              <label className="c-domain-migration-import__label" htmlFor="domain-migration-code">
                {t('migrationCode')}</label>
              <Textarea
                id="domain-migration-code"
                value={manualCode}
                onChange={(event) => setManualCode(event.target.value)}
                placeholder={t('migrationCodePlaceholder')}
                className="c-domain-migration-import__code"
              />
              <div className="c-domain-migration-import__actions">
                <Button type="submit" disabled={!isHydrated || isImporting}>
                  {isImporting ? t('importing') : t('importMigrationCode')}
                </Button>
              </div>
            </form>
          </section>
        ) : null}
      </section>

      {success ? (
        <aside className="c-domain-migration-banner c-domain-migration-banner--success" aria-label={t('migrationSuccessNotice')}>
          <div className="c-domain-migration-banner__content">
            <div className="c-domain-migration-banner__copy">
              <p className="c-domain-migration-banner__title" role="status">
                {t('migratedFavorites', { count: success.favoriteCount })}</p>
              {success.defaultVersionImported ? (
                <p className="c-domain-migration-banner__body">{t('versionMigrationComplete')}</p>
              ) : (
                <p className="c-domain-migration-banner__body">{t('updateBookmark')}</p>
              )}
            </div>
            <div className="c-domain-migration-banner__actions" role="group" aria-label={t('finishMigrationActions')}>
              <div className="c-domain-migration-banner__countdown" aria-label={t('redirectCountdown')}>
                <span className="c-domain-migration-banner__countdown-mark" aria-hidden />
                <span className="c-domain-migration-banner__countdown-text">{t('redirectInSeconds', { seconds: remainingSeconds })}</span>
              </div>
              <Button type="button" onClick={enterNow}>
                {t('enterNow')}<ArrowRight aria-hidden data-icon="inline-end" />
              </Button>
            </div>
          </div>
        </aside>
      ) : null}
    </main>
  );
}
