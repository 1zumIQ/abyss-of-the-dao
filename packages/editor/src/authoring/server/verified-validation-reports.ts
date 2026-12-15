import 'server-only';

import {
  ValidationExecutionReportSchemaVersion,
  type ValidationExecutionReportDataV1,
} from '@daoyuan/validation/domain';

type CompletedValidationReport = Extract<ValidationExecutionReportDataV1, { status: 'completed' }>;

export type VerifiedValidationFindings = CompletedValidationReport['findings'];

/** Retained canonical report bytes; a larger report is verified on every read. */
export const VERIFIED_VALIDATION_REPORT_CACHE_BYTES = 8 * 1024 * 1024;

export type VerifiedValidationReportIdentity = Readonly<{
  validationRunId: string;
  reportHash: string;
}>;

/**
 * Findings of terminal validation reports this process already verified
 * against their stored hash. A terminal report is immutable, so its run, hash
 * and decoder version name exactly one decoded value. Callers still check
 * access and run lineage on every read before they ask for it.
 */
export type VerifiedValidationReportCache = Readonly<{
  get(identity: VerifiedValidationReportIdentity): VerifiedValidationFindings | undefined;
  set(
    identity: VerifiedValidationReportIdentity,
    findings: VerifiedValidationFindings,
    payloadBytes: number,
  ): void;
}>;

function cacheKey({ validationRunId, reportHash }: VerifiedValidationReportIdentity): string {
  return `${ValidationExecutionReportSchemaVersion}:${validationRunId}:${reportHash}`;
}

/** A least-recently-used cache bounded by the verified canonical bytes it retains. */
export function createVerifiedValidationReportCache(
  maxBytes: number = VERIFIED_VALIDATION_REPORT_CACHE_BYTES,
): VerifiedValidationReportCache {
  const entries = new Map<string, Readonly<{ findings: VerifiedValidationFindings; payloadBytes: number }>>();
  let retainedBytes = 0;
  return Object.freeze({
    get(identity) {
      const key = cacheKey(identity);
      const entry = entries.get(key);
      if (!entry) return undefined;
      entries.delete(key);
      entries.set(key, entry);
      return entry.findings;
    },
    set(identity, findings, payloadBytes) {
      if (payloadBytes > maxBytes) return;
      const key = cacheKey(identity);
      const previous = entries.get(key);
      if (previous) {
        entries.delete(key);
        retainedBytes -= previous.payloadBytes;
      }
      entries.set(key, { findings, payloadBytes });
      retainedBytes += payloadBytes;
      for (const [oldestKey, oldest] of entries) {
        if (retainedBytes <= maxBytes) break;
        entries.delete(oldestKey);
        retainedBytes -= oldest.payloadBytes;
      }
    },
  });
}
