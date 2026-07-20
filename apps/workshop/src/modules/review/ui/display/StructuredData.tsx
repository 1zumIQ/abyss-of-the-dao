import { formatStructuredValue } from './format';

export interface StructuredDataProps {
  value: unknown;
  label?: string;
}

/** Renders parsed DTO data only as an escaped React text node. */
export function StructuredData({ value, label }: StructuredDataProps) {
  return (
    <pre className="c-review-source" aria-label={label}>
      <code>{formatStructuredValue(value)}</code>
    </pre>
  );
}
