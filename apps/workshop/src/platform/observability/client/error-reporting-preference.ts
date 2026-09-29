'use client';

import { createCurrentVersionedEnvelopeCodec } from '@daoyuan/schema/versioned-envelope';
import { z } from 'zod';

export const WORKSHOP_ERROR_REPORTING_STORAGE_KEY = 'daoyuan_workshop_error_reporting';

const preferenceCodec = createCurrentVersionedEnvelopeCodec({
  schemaVersion: 1,
  dataSchema: z.object({ enabled: z.boolean() }),
});

export type WorkshopErrorReportingPreference = Readonly<{
  enabled: boolean;
  storageAvailable: boolean;
}>;

const unavailablePreference: WorkshopErrorReportingPreference = {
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
  if (event.key !== null && event.key !== WORKSHOP_ERROR_REPORTING_STORAGE_KEY) return;
  notifyPreferenceChanged();
}

/** Read the current browser context at the final send boundary, without trusting cached UI state. */
export function readWorkshopErrorReportingPreference(): WorkshopErrorReportingPreference {
  if (blockedByFailedWrite || typeof window === 'undefined') return unavailablePreference;
  try {
    const stored = window.localStorage.getItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY);
    return { enabled: decodePreference(stored), storageAvailable: true };
  } catch {
    return unavailablePreference;
  }
}

/** A failed write or read-back immediately closes the send gate in this page. */
export function writeWorkshopErrorReportingPreference(enabled: boolean): boolean {
  blockedByFailedWrite = true;
  let committed = false;
  try {
    const storage = window.localStorage;
    if (enabled) {
      storage.setItem(
        WORKSHOP_ERROR_REPORTING_STORAGE_KEY,
        preferenceCodec.encodeJson({ enabled: true }),
      );
    } else {
      storage.removeItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY);
    }
    const stored = storage.getItem(WORKSHOP_ERROR_REPORTING_STORAGE_KEY);
    committed = enabled ? decodePreference(stored) : stored === null;
  } catch {
    // Storage can be disabled or evicted between writing and reading back.
  }
  blockedByFailedWrite = !committed;
  notifyPreferenceChanged();
  return committed;
}

/** Notify local components and connected embeds after writes in this tab or other tabs. */
export function subscribeWorkshopErrorReportingPreference(listener: () => void): () => void {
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
