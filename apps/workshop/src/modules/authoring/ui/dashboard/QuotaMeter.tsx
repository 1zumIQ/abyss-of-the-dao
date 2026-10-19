'use client';
import { useTranslations } from '@daoyuan/i18n/react';
import { messages } from '@/modules/authoring/ui/dashboard/messages';
export interface QuotaMeterProps {
  label: string;
  usedBytes: number;
  quotaBytes: number;
  /** Show below the usage meter in full mode and to screen readers only in compact mode. Omit when absent, such as with a breakdown. */
  detail?: string;
  breakdown?: readonly Readonly<{ label: string; bytes: number }>[];
  compact?: boolean;
}

const BYTE_UNITS = ['B', 'KiB', 'MiB', 'GiB'] as const;

export function formatBytes(bytes: number): string {
  if (bytes === 0) return '0 B';
  const unit = Math.min(
    Math.floor(Math.log(bytes) / Math.log(1024)),
    BYTE_UNITS.length - 1,
  );
  const value = bytes / (1024 ** unit);
  return `${value >= 10 || unit === 0 ? value.toFixed(0) : value.toFixed(1)} ${BYTE_UNITS[unit]}`;
}

export function QuotaMeter({
  breakdown,
  compact = false,
  detail,
  label,
  quotaBytes,
  usedBytes,
}: QuotaMeterProps) {
  const translateCopy = useTranslations(messages);
  const percentage = quotaBytes === 0
    ? 0
    : Math.min(100, Math.max(0, (usedBytes / quotaBytes) * 100));
  const state = percentage >= 95 ? 'critical' : percentage >= 80 ? 'warning' : undefined;
  return (
    <div className="c-meter" data-compact={compact || undefined} data-state={state}>
      <div className="c-meter__head">
        <span className="c-meter__label">{label}</span>
        <span className="c-meter__value">
          {formatBytes(usedBytes)} / {formatBytes(quotaBytes)}
        </span>
      </div>
      <div
        className="c-meter__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={quotaBytes}
        aria-valuenow={Math.min(usedBytes, quotaBytes)}
      >
        <div className="c-meter__fill" style={{ inlineSize: `${percentage}%` }} />
      </div>
      {breakdown && breakdown.length > 0 ? (
        <dl className="c-meter__breakdown" aria-label={translateCopy("quotameter.details", { value1: String(label) })}>
          {breakdown.map((item) => (
            <div className="c-meter__breakdown-item" key={item.label}>
              <dt>{item.label}</dt>
              <dd>{formatBytes(item.bytes)}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      {detail ? (
        <p className={compact ? 'sr-only' : 'c-meter__detail'}>{detail}</p>
      ) : null}
    </div>
  );
}
