import { cac } from 'cac';

/**
 * Shared declarative CLI parsing for tooling scripts. Each script declares its
 * cac options; flags, `--flag=value` forms, missing values, unknown options,
 * and numeric-looking values are handled here with stable error messages.
 * Scripts keep their own value validation and usage text.
 */
export type ParseCliOptionsInput = Readonly<{
  /** Command name used in cac error output and help. */
  name: string;
  args: readonly string[];
  /** cac option specifications, e.g. `'--apply'`, `'--zone-id <zoneId>'`. */
  options: readonly string[];
  /**
   * Raised for unknown options. When it contains `%s`, the placeholder is
   * replaced with the offending argument; otherwise the string is used as-is.
   */
  unknownError: string;
  /**
   * Raised when a value flag is left dangling without its value. When
   * omitted, `Missing value for <flag>` is used.
   */
  missingValueError?: string;
}>;

export function parseCliOptions(
  input: ParseCliOptionsInput,
): Readonly<Record<string, unknown>> {
  const knownFlags = new Set<string>();
  const requiredFlags = new Set<string>();
  const cli = cac(input.name);
  for (const option of input.options) {
    cli.option(option, '');
    const [spec] = option.split(/\s+/u);
    knownFlags.add(spec);
    if (option.includes('<')) requiredFlags.add(spec);
  }

  for (let index = 0; index < input.args.length; index += 1) {
    const argument = input.args[index];
    if (!argument.startsWith('-') || argument === '-') continue;
    const flag = argument.split('=')[0]!;
    const equalsValue = argument.includes('=') ? argument.slice(flag.length + 1) : null;
    if (flag === '--') continue;
    if (!knownFlags.has(flag)) {
      throw new Error(input.unknownError.includes('%s')
        ? input.unknownError.replace('%s', flag)
        : input.unknownError);
    }
    if (!requiredFlags.has(flag)) continue;
    if (equalsValue !== null && equalsValue !== '') continue;
    const next = input.args[index + 1];
    if (
      equalsValue === ''
      || next === undefined
      || next === ''
      || next.startsWith('-')
    ) {
      throw new Error(
        input.missingValueError
          ?? `Missing value for ${flag}`,
      );
    }
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = cli.parse(
      ['node', input.name, ...input.args],
      { run: false },
    ).options;
  } catch {
    throw new Error(input.unknownError);
  }

  const normalized: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(parsed)) {
    // mri accumulates repeated flags into arrays; take the last occurrence so
    // repeated boolean/value flags keep the historical idempotent/last-wins
    // behavior instead of silently toggling off (e.g. `--apply --apply`).
    const last = Array.isArray(value) ? value.at(-1) : value;
    normalized[key] = typeof last === 'number' ? String(last) : last;
  }
  return normalized;
}

export function assertNoRepeatedFlags(
  args: readonly string[],
  usage: string,
): void {
  const seen = new Set<string>();
  for (const argument of args) {
    if (!argument.startsWith('-') || argument.includes('=')) continue;
    if (seen.has(argument)) throw new Error(usage);
    seen.add(argument);
  }
}

export function assertNoFlagEquals(
  args: readonly string[],
  usage: string,
): void {
  if (args.some((argument) => (
    argument.startsWith('--') && argument.includes('=')
  ))) {
    throw new Error(usage);
  }
}
