import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export type JsonPrimitive = string | number | boolean | null;
export type JsonValue = JsonPrimitive | JsonValue[] | { [key: string]: JsonValue };

export const ARCHITECTURE_BASELINE_FILES = {
  routes: 'routes.json',
  publicAssets: 'public-assets.json',
  widgetContract: 'widget-contract.json',
  generatedCatalog: 'generated-catalog.json',
  redisScripts: 'redis-scripts.sha256.json',
  cssContract: 'css-contract.json',
} as const;

export type ArchitectureBaselineName = keyof typeof ARCHITECTURE_BASELINE_FILES;
export type ArchitectureBaselines = Record<ArchitectureBaselineName, JsonValue>;

/** Locale-independent UTF-16 code-unit ordering for every persisted baseline collection. */
export function compareCodeUnits(left: string, right: string): number {
  if (left < right) return -1;
  if (left > right) return 1;
  return 0;
}

export function sha256(value: string | Buffer): string {
  return createHash('sha256').update(value).digest('hex');
}

export function toJsonValue(value: unknown): JsonValue {
  if (value === null || typeof value === 'string' || typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) throw new Error('Architecture baselines cannot contain non-finite numbers.');
    return value;
  }
  if (Array.isArray(value)) return value.map(toJsonValue);
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .filter(([, child]) => child !== undefined)
        .sort(([left], [right]) => compareCodeUnits(left, right))
        .map(([key, child]) => [key, toJsonValue(child)]),
    );
  }
  throw new Error(`Architecture baselines cannot serialize ${typeof value} values.`);
}

export function stableJson(value: unknown): string {
  return `${JSON.stringify(toJsonValue(value), null, 2)}\n`;
}

export function readJsonFile(pathname: string): unknown {
  return JSON.parse(fs.readFileSync(pathname, 'utf8')) as unknown;
}

export function listFiles(root: string): string[] {
  if (!fs.existsSync(root)) return [];
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      const pathname = path.join(directory, entry.name);
      if (entry.isDirectory()) visit(pathname);
      else if (entry.isFile()) files.push(pathname);
    }
  };
  visit(root);
  return files.sort(compareCodeUnits);
}

export function slashPath(value: string): string {
  return value.split(path.sep).join('/');
}

export function firstDifference(left: JsonValue, right: JsonValue, at = '$'): string | undefined {
  if (Object.is(left, right)) return undefined;
  if (Array.isArray(left) && Array.isArray(right)) {
    if (left.length !== right.length) return `${at}.length`;
    for (let index = 0; index < left.length; index += 1) {
      const difference = firstDifference(left[index]!, right[index]!, `${at}[${index}]`);
      if (difference) return difference;
    }
    return undefined;
  }
  if (isJsonObject(left) && isJsonObject(right)) {
    const keys = [...new Set([...Object.keys(left), ...Object.keys(right)])].sort(compareCodeUnits);
    for (const key of keys) {
      if (!(key in left) || !(key in right)) return `${at}.${key}`;
      const difference = firstDifference(left[key]!, right[key]!, `${at}.${key}`);
      if (difference) return difference;
    }
    return undefined;
  }
  return at;
}

function isJsonObject(value: JsonValue): value is { [key: string]: JsonValue } {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function compareArchitectureBaselines(
  projectRoot: string,
  actual: ArchitectureBaselines,
): void {
  const baselineRoot = path.join(projectRoot, 'tooling', 'architecture', 'baselines');
  const failures: string[] = [];

  for (const [name, filename] of Object.entries(ARCHITECTURE_BASELINE_FILES) as Array<
    [ArchitectureBaselineName, string]
  >) {
    const pathname = path.join(baselineRoot, filename);
    if (!fs.existsSync(pathname)) {
      failures.push(`${filename}: missing (run with --update only after reviewing the fresh extraction)`);
      continue;
    }
    let expected: JsonValue;
    try {
      expected = toJsonValue(readJsonFile(pathname));
    } catch {
      failures.push(`${filename}: invalid JSON`);
      continue;
    }
    const normalizedActual = toJsonValue(actual[name]);
    const difference = firstDifference(expected, normalizedActual);
    if (difference) {
      failures.push(
        `${filename}: differs at ${difference} (expected ${sha256(stableJson(expected)).slice(0, 12)}, actual ${sha256(stableJson(normalizedActual)).slice(0, 12)})`,
      );
    }
  }

  if (failures.length > 0) {
    throw new Error(
      ['Architecture baseline validation failed:', ...failures.map((failure) => `- ${failure}`)].join('\n'),
    );
  }
}

export function updateArchitectureBaselines(projectRoot: string, actual: ArchitectureBaselines): void {
  const baselineRoot = path.join(projectRoot, 'tooling', 'architecture', 'baselines');
  fs.mkdirSync(baselineRoot, { recursive: true });
  const transactionRoot = fs.mkdtempSync(path.join(baselineRoot, '.update-'));
  const stagedRoot = path.join(transactionRoot, 'staged');
  const backupRoot = path.join(transactionRoot, 'backup');
  const entries = Object.entries(ARCHITECTURE_BASELINE_FILES) as Array<
    [ArchitectureBaselineName, string]
  >;
  const originalFiles = new Set<string>();
  const installedFiles: string[] = [];

  try {
    fs.mkdirSync(stagedRoot);
    fs.mkdirSync(backupRoot);

    // Complete every serialization and write before replacing any accepted file.
    for (const [name, filename] of entries) {
      fs.writeFileSync(path.join(stagedRoot, filename), stableJson(actual[name]), {
        encoding: 'utf8',
        flag: 'wx',
      });
      const target = path.join(baselineRoot, filename);
      if (fs.existsSync(target)) {
        originalFiles.add(filename);
        fs.copyFileSync(target, path.join(backupRoot, filename), fs.constants.COPYFILE_EXCL);
      }
    }

    for (const [, filename] of entries) {
      fs.renameSync(path.join(stagedRoot, filename), path.join(baselineRoot, filename));
      installedFiles.push(filename);
    }
  } catch (error) {
    for (const filename of installedFiles.reverse()) {
      const target = path.join(baselineRoot, filename);
      if (originalFiles.has(filename)) {
        fs.renameSync(path.join(backupRoot, filename), target);
      } else {
        fs.rmSync(target, { force: true });
      }
    }
    throw error;
  } finally {
    fs.rmSync(transactionRoot, { recursive: true, force: true });
  }
}

export function valueShape(value: unknown): JsonValue {
  if (value === null) return 'null';
  if (Array.isArray(value)) {
    const shapes = [...new Set(value.map((item) => stableJson(valueShape(item)).trim()))]
      .sort(compareCodeUnits)
      .map((shape) => JSON.parse(shape) as JsonValue);
    return { type: 'array', items: shapes };
  }
  if (typeof value === 'object') {
    return Object.fromEntries(
      Object.entries(value as Record<string, unknown>)
        .sort(([left], [right]) => compareCodeUnits(left, right))
        .map(([key, child]) => [key, valueShape(child)]),
    );
  }
  return typeof value;
}
