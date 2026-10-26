'use client';
import { localizeMigrationError, messages } from "./messages";
import { useLocale, useTranslations } from '@daoyuan/i18n/react';

import { Textarea } from '@daoyuan/ui/textarea';
import { AlertCircle, ArrowRight, ClipboardPaste } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { MIGRATION_IMPORTED_STORAGE_KEY, decodeMigrationCode, sanitizeReturnToPath } from '@/features/preferences/migration/preference-migration';
import { encodeMigrationTimestampMarker } from '@/features/preferences/migration/storage-codecs';
import { Button } from '@daoyuan/ui/button';
import { useUserPreferences } from '@/features/preferences/UserPreferencesProvider';

type ImportSuccess = {
  favoriteCount: number;
  defaultVersionImported: boolean;
  returnTo: string;
};

const MIGRATION_SUCCESS_AUTO_NAVIGATE_DELAY_MS = 10000;
const MIGRATION_SUCCESS_AUTO_NAVIGATE_DELAY_SECONDS = Math.ceil(MIGRATION_SUCCESS_AUTO_NAVIGATE_DELAY_MS / 1000);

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
  } catch {
    // Best effort only. The marker must not fail an otherwise successful import.
  }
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
  const processedHashRef = useRef<string | null>(null);
  const timeoutRef = useRef<number | null>(null);
  const intervalRef = useRef<number | null>(null);
  const isHydrated = isFavoriteListHydrated && isVersionHydrated;

  const navigateToReturnPath = useCallback((returnTo: string) => {
    router.replace(returnTo as Route);
  }, [router]);

  const clearSuccessTimers = useCallback(() => {
    if (timeoutRef.current !== null) {
      window.clearTimeout(timeoutRef.current);
      timeoutRef.current = null;
    }

    if (intervalRef.current !== null) {
      window.clearInterval(intervalRef.current);
      intervalRef.current = null;
    }
  }, []);

  const importCode = useCallback((code: string) => {
    const normalizedCode = code.trim();
    if (!normalizedCode) {
      setError(messages.en.enterMigrationCode);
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
      setError(decoded.error);
      return;
    }

    const persistence = mergeImportedPreferences({
      favorites: decoded.value.favorites,
      defaultVersion: decoded.value.defaultVersion,
    });

    if (!persistence.ok) {
      setIsImporting(false);
      setSuccess(null);
      setError(persistence.error);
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
    clearSuccessTimers();

    intervalRef.current = window.setInterval(() => {
      setRemainingSeconds((currentSeconds) => Math.max(currentSeconds - 1, 0));
    }, 1000);

    timeoutRef.current = window.setTimeout(() => {
      clearSuccessTimers();
      navigateToReturnPath(returnTo);
    }, MIGRATION_SUCCESS_AUTO_NAVIGATE_DELAY_MS);
  }, [clearSuccessTimers, mergeImportedPreferences, navigateToReturnPath]);

  useEffect(() => {
    if (!isHydrated) return;

    const hashCode = readHashImportCode();
    if (!hashCode || processedHashRef.current === hashCode) return;

    processedHashRef.current = hashCode;
    importCode(hashCode);
  }, [importCode, isHydrated]);

  useEffect(() => () => {
    clearSuccessTimers();
  }, [clearSuccessTimers]);

  function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    importCode(manualCode);
  }

  function enterNow() {
    if (!success) return;
    clearSuccessTimers();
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
