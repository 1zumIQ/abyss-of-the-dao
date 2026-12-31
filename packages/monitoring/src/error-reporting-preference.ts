'use client';

import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import * as z from 'zod';

/**
 * One opt-in for every app on the origin. The key predates the Wiki reporter
 * and stays unchanged so stored choices keep applying.
 */
export const ERROR_REPORTING_STORAGE_KEY = 'daoyuan_workshop_error_reporting';

const preferenceCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({ enabled: z.boolean() }),
});

export type ErrorReportingPreference = Readonly<{
  enabled: boolean;
  storageAvailable: boolean;
}>;

const unavailablePreference: ErrorReportingPreference = {
  enabled: false,
  storageAvailable: false,
};

const listeners = new Set<() => void>();
let blockedByFailedWrite = false;

function decodePreference(stored: string | null): boolean {
  if (stored === null) return false;
  const result = preferenceCodec.safeDecodeJson(stored);
  return result.success && result.data.data.enabled;
}

function notifyPreferenceChanged(): void {
  for (const listener of listeners) listener();
}

function onStorage(event: StorageEvent): void {
  if (event.key !== null && event.key !== ERROR_REPORTING_STORAGE_KEY) return;
  notifyPreferenceChanged();
}

/** Read the current browser context at the final send boundary, without trusting cached UI state. */
export function readErrorReportingPreference(): ErrorReportingPreference {
  if (blockedByFailedWrite || typeof window === 'undefined') return unavailablePreference;
  try {
    const stored = window.localStorage.getItem(ERROR_REPORTING_STORAGE_KEY);
    return { enabled: decodePreference(stored), storageAvailable: true };
  } catch {
    // Storage the browser denies cannot hold a consent, so reporting stays off and the settings say so.
    return unavailablePreference;
  }
}

/** A failed write or read-back immediately closes the send gate in this page. */
export function writeErrorReportingPreference(enabled: boolean): boolean {
  blockedByFailedWrite = true;
  let committed = false;
  try {
    const storage = window.localStorage;
    if (enabled) {
      storage.setItem(
        ERROR_REPORTING_STORAGE_KEY,
        preferenceCodec.encodeJson({ enabled: true }),
      );
    } else {
      storage.removeItem(ERROR_REPORTING_STORAGE_KEY);
    }
    const stored = storage.getItem(ERROR_REPORTING_STORAGE_KEY);
    committed = enabled ? decodePreference(stored) : stored === null;
  // oxlint-disable-next-line daoyuan-errors/no-silent-swallow -- Storage disabled or evicted mid-write leaves committed false, which closes the send gate; that false is the answer the caller acts on.
  } catch {}
  blockedByFailedWrite = !committed;
  notifyPreferenceChanged();
  return committed;
}

/** Notify local components and connected embeds after writes in this tab or other tabs. */
export function subscribeErrorReportingPreference(listener: () => void): () => void {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== 'undefined') {
    window.addEventListener('storage', onStorage);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('storage', onStorage);
    }
  };
}
