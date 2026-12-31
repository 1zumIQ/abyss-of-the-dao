import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';

type Environment = Readonly<Record<string, string | undefined>>;

export interface LocalEnvironmentOptions {
  /** The process variables that stand in for a missing file. */
  readonly environment?: Environment;
  /**
   * Values another local file already settled, such as Wiki's development
   * origins, which win over the process for names this template leaves empty.
   */
  readonly local?: Readonly<Record<string, string>>;
}

function readValues(path: string): Record<string, string> {
  return Object.fromEntries(Object.entries(parseEnv(readFileSync(path, 'utf8'))).filter(
    (entry): entry is [string, string] => typeof entry[1] === 'string',
  ));
}

/**
 * A template value of `true` or `false` is a switch's default, such as a
 * Sentry enable flag, and a value the environment sets explicitly replaces it.
 * Any other template value is a development setting, such as a loopback
 * origin, that a Preview value of the same name must not replace.
 */
function isSwitchDefault(value: string): boolean {
  return value === 'true' || value === 'false';
}

function processValue(environment: Environment, name: string): string | undefined {
  const value = environment[name];
  return value === undefined || value === '' ? undefined : value;
}

/**
 * What an ignored local file holds when it is missing, built from its
 * checked-in template. A template setting, such as a loopback origin, is kept.
 * A switch default (`true` or `false`) takes the process value of the same
 * name when the process sets one. A name the template leaves empty is an
 * input, such as a Preview secret, and takes the `local` value or else the
 * process value. Cloud setup writes exactly these values to the file.
 */
export function localEnvironmentFallback(
  template: string,
  { environment = process.env, local = {} }: LocalEnvironmentOptions = {},
): Record<string, string> {
  return Object.fromEntries(Object.entries(readValues(template)).map(([name, value]) => [
    name,
    value === ''
      ? local[name] ?? environment[name] ?? ''
      : isSwitchDefault(value) ? processValue(environment, name) ?? value : value,
  ]));
}

/** The names a template leaves to the process (inputs and switches) that the process sets. */
export function processInputNames(template: string, environment: Environment = process.env): string[] {
  return Object.entries(readValues(template))
    .filter(([name, value]) => (value === '' || isSwitchDefault(value))
      && processValue(environment, name) !== undefined)
    .map(([name]) => name);
}

/**
 * The values of an ignored local environment file. The file wins when it
 * exists; a cloud session that has none reads its environment variables
 * through the template instead (see `localEnvironmentFallback`).
 */
export function readLocalEnvironmentFile(
  file: string,
  template: string,
  options: LocalEnvironmentOptions = {},
): Record<string, string> {
  return existsSync(file) ? readValues(file) : localEnvironmentFallback(template, options);
}

/**
 * Dotenv text that reads back as `values` in both Node's and the `dotenv`
 * parser: each value sits in a quote it does not contain. Double quotes expand
 * backslash escapes, so they never hold a backslash.
 */
export function formatLocalEnvironmentFile(values: Readonly<Record<string, string>>): string {
  return Object.entries(values).map(([name, value]) => {
    const quote = ["'", '"', '`'].find((mark) => !value.includes(mark) && !(mark === '"' && value.includes('\\')));
    if (quote === undefined || /[\r\n]/u.test(value)) {
      throw new Error(`${name} cannot be written to a dotenv file`);
    }
    return `${name}=${quote}${value}${quote}\n`;
  }).join('');
}
