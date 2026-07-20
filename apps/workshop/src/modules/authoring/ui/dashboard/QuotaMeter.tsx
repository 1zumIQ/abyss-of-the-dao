export interface QuotaMeterProps {
  label: string;
  usedBytes: number;
  quotaBytes: number;
  detail: string;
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
  detail,
  label,
  quotaBytes,
  usedBytes,
}: QuotaMeterProps) {
  const percentage = quotaBytes === 0
    ? 0
    : Math.min(100, Math.max(0, (usedBytes / quotaBytes) * 100));
  const state = percentage >= 95 ? 'critical' : percentage >= 80 ? 'warning' : undefined;
  return (
    <div className="c-meter" data-state={state}>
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
      <p className="c-meter__detail">{detail}</p>
    </div>
  );
}
