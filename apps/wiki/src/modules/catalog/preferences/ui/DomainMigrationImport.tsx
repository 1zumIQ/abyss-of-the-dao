'use client';

import { Textarea } from '@daoyuan/ui/textarea';
import { AlertCircle, ArrowRight, ClipboardPaste } from 'lucide-react';
import type { Route } from 'next';
import { useRouter } from 'next/navigation';
import { FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import {
  MIGRATION_IMPORTED_STORAGE_KEY, decodeMigrationCode, encodeMigrationTimestampMarker, sanitizeReturnToPath, } from '@/modules/catalog/preferences/migration';
import { Button } from '@daoyuan/ui/button';
import { useUserPreferences } from '@/modules/catalog/preferences/client';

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
      setError('请输入迁移码。');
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
          <p className="c-domain-migration-import__eyebrow">迁移控制台</p>
          <h1 id="domain-migration-title">导入旧域名收藏</h1>
          <p className="c-domain-migration-import__intro">
            自动导入会在打开迁移链接后立即执行。
          </p>
        </div>

        {error ? (
          <div className="c-domain-migration-import__error" role="alert">
            <AlertCircle aria-hidden />
            <p>{error}</p>
          </div>
        ) : null}

        {!success ? (
          <section className="c-domain-migration-import__manual" aria-labelledby="domain-migration-manual-title">
            <div className="c-domain-migration-import__section-head">
              <ClipboardPaste aria-hidden />
              <div>
                <h2 id="domain-migration-manual-title">手动导入</h2>
                <p>如果迁移链接没有自动导入，请粘贴旧域名提示里的迁移码。</p>
              </div>
            </div>
            <form className="c-domain-migration-import__form" onSubmit={handleSubmit}>
              <label className="c-domain-migration-import__label" htmlFor="domain-migration-code">
                迁移码
              </label>
              <Textarea
                id="domain-migration-code"
                value={manualCode}
                onChange={(event) => setManualCode(event.target.value)}
                placeholder="粘贴旧域名迁移提示中的迁移码"
                className="c-domain-migration-import__code"
              />
              <div className="c-domain-migration-import__actions">
                <Button type="submit" disabled={!isHydrated || isImporting}>
                  {isImporting ? '正在导入' : '导入迁移码'}
                </Button>
              </div>
            </form>
          </section>
        ) : null}
      </section>

      {success ? (
        <aside className="c-domain-migration-banner c-domain-migration-banner--success" aria-label="迁移成功提示">
          <div className="c-domain-migration-banner__content">
            <div className="c-domain-migration-banner__copy">
              <div className="c-domain-migration-banner__meta">
                <span className="c-domain-migration-banner__eyebrow">新域名</span>
                <span className="c-domain-migration-banner__metric">迁移完成</span>
              </div>
              <p className="c-domain-migration-banner__title" role="status">
                已迁移 {success.favoriteCount} 个收藏
              </p>
              {success.defaultVersionImported ? (
                <p className="c-domain-migration-banner__body">默认版本已同步。建议将浏览器书签更新为新域名。</p>
              ) : (
                <p className="c-domain-migration-banner__body">建议将浏览器书签更新为新域名。</p>
              )}
            </div>
            <div className="c-domain-migration-banner__actions" role="group" aria-label="完成迁移操作">
              <div className="c-domain-migration-banner__countdown" aria-label="自动跳转倒计时">
                <span className="c-domain-migration-banner__countdown-mark" aria-hidden />
                <span className="c-domain-migration-banner__countdown-text">{remainingSeconds} 秒后进入</span>
              </div>
              <Button type="button" onClick={enterNow}>
                立即进入
                <ArrowRight aria-hidden data-icon="inline-end" />
              </Button>
            </div>
          </div>
        </aside>
      ) : null}
    </main>
  );
}
