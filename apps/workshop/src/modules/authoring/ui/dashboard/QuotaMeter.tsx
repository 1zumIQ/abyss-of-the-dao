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
  return (
    <div className="c-authoring-quota">
      <div className="c-authoring-quota__heading">
        <span>{label}</span>
        <strong>{formatBytes(usedBytes)} / {formatBytes(quotaBytes)}</strong>
      </div>
      <div
        className="c-authoring-quota__track"
        role="progressbar"
        aria-label={label}
        aria-valuemin={0}
        aria-valuemax={quotaBytes}
        aria-valuenow={Math.min(usedBytes, quotaBytes)}
      >
        <span style={{ inlineSize: `${percentage}%` }} />
      </div>
      <p>{detail}</p>
    </div>
  );
}
