/** Tavern stores some integers as strings; submissions keep the number. */
export function normalizeInteger(value: number | string): number | string {
  if (typeof value === 'number') return value;
  if (!/^-?(?:0|[1-9]\d*)$/u.test(value)) return value;
  const parsed = Number(value);
  return Number.isSafeInteger(parsed) ? parsed : value;
}

export function normalizeNullableInteger(
  value: number | string | null,
): number | string | null {
  return value === null ? null : normalizeInteger(value);
}
