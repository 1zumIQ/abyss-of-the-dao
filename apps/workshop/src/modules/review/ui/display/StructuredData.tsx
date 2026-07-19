import { formatStructuredValue } from './format';
import styles from './display.module.css';

export interface StructuredDataProps {
  value: unknown;
  label?: string;
}

/** Renders parsed DTO data only as an escaped React text node. */
export function StructuredData({ value, label }: StructuredDataProps) {
  return (
    <pre className={styles.structuredData} aria-label={label}>
      <code>{formatStructuredValue(value)}</code>
    </pre>
  );
}
