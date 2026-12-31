export function rawFirewallFingerprint(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(rawFirewallFingerprint).join(',')}]`;
  if (value && typeof value === 'object') {
    const record = value as Readonly<Record<string, unknown>>;
    return `{${Object.keys(record).sort().map((key) => (
      `${JSON.stringify(key)}:${rawFirewallFingerprint(record[key])}`
    )).join(',')}}`;
  }
  return JSON.stringify(value);
}
