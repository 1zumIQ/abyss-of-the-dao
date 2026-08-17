import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import semver from 'semver';
import ts from 'typescript';
import { z } from 'zod';
import {
  CATALOG_VERSION_POLICY,
  CATALOG_VERSION_REGISTRY,
} from '@daoyuan/catalog/versioning';
import { extractDaoYuanCoreVersion } from '@daoyuan/catalog/versioning/core-version';
import { catalogDataPackageRoot, monorepoRoot } from '@daoyuan/catalog-data/paths';
import { decodePortraitsJson } from '../images/portrait-sources';

export type CatalogVersionRegistryEntry = {
  key: string;
  label: string;
  coreVersion: string;
  sourceFile: string;
};

export type CatalogVersionPolicyInput = {
  published: readonly string[];
  default: string;
  termIndexLatest: string;
};

export type CatalogVersionValidationOptions = {
  projectRoot?: string;
  productionRoot?: string;
  registry?: readonly CatalogVersionRegistryEntry[];
  policy?: CatalogVersionPolicyInput;
  scanProductionSources?: boolean;
};

const GENERATED_MANIFEST_EXPORTS = [
  ['index-manifest.ts', 'datasetIndexLoaders'],
  ['manifest.ts', 'datasetCharacterLoaders'],
  ['manifest.ts', 'datasetLoreIndexLoaders'],
  ['manifest.ts', 'datasetLoreLoaders'],
  ['manifest.ts', 'datasetFortuneIndexLoaders'],
  ['manifest.ts', 'termSummaryLoaders'],
] as const;

const PRODUCTION_SOURCE_EXTENSIONS = new Set([
  '.ts', '.tsx', '.mts', '.cts', '.js', '.mjs', '.cjs',
]);

const NON_AUTHORITATIVE_SOURCE_DIRECTORIES = new Set([
  'dist',
  'generated',
]);

const catalogSourceNameSchema = z.object({
  data: z.object({
    name: z.string(),
  }),
});
const imageDiscoverySchema = z.enum(['legacy', 'portraits-json']);
const imageDiscoveryBucketSchema = z.object({
  imageDiscovery: imageDiscoverySchema.optional(),
});
const imageDiscoverySettingsSchema = z.object({
  $all: z.object({
    imageDiscovery: imageDiscoverySchema,
  }),
}).catchall(z.unknown());

export function validateCatalogVersions(
  options: CatalogVersionValidationOptions = {},
): string[] {
  const projectRoot = options.projectRoot ?? catalogDataPackageRoot;
  const productionRoot = options.productionRoot ?? (
    options.projectRoot ? projectRoot : monorepoRoot
  );
  const registry = options.registry ?? CATALOG_VERSION_REGISTRY;
  const policy = options.policy ?? CATALOG_VERSION_POLICY;
  const errors = [
    ...validateRegistryAndPolicy(projectRoot, registry, policy),
    ...validateImageDiscoveryInputs(projectRoot, registry),
    ...validateGeneratedCoverage(projectRoot, registry),
  ];
  if (options.scanProductionSources !== false) {
    errors.push(...validateProductionVersionFacts(
      productionRoot,
      registry.map(({ key }) => key),
      policy.published,
    ));
  }
  return errors;
}

export function validateImageDiscoveryInputs(
  projectRoot: string,
  registry: readonly Pick<CatalogVersionRegistryEntry, 'key'>[],
): string[] {
  const settingsPath = path.resolve(
    projectRoot,
    'data',
    'catalog',
    'extraction-settings.json',
  );
  if (!isFile(settingsPath)) {
    return [`Missing Catalog extraction settings: ${slash(settingsPath)}`];
  }

  let settings: unknown;
  try {
    settings = JSON.parse(fs.readFileSync(settingsPath, 'utf8')) as unknown;
  } catch {
    return [`Catalog extraction settings are not valid JSON: ${slash(settingsPath)}`];
  }
  const parsedSettings = imageDiscoverySettingsSchema.safeParse(settings);
  if (!parsedSettings.success) {
    return [`Catalog extraction settings must define $all: ${slash(settingsPath)}`];
  }

  const errors: string[] = [];
  const defaultDiscovery = parsedSettings.data.$all.imageDiscovery;
  for (const { key } of registry) {
    const versionBucket = parsedSettings.data[key];
    const parsedBucket = versionBucket === undefined
      ? undefined
      : imageDiscoveryBucketSchema.safeParse(versionBucket);
    if (parsedBucket && !parsedBucket.success) {
      errors.push(
        `Catalog image discovery for ${key} must be legacy or portraits-json`,
      );
      continue;
    }
    const imageDiscovery = parsedBucket?.data.imageDiscovery ?? defaultDiscovery;
    if (imageDiscovery === 'legacy') continue;

    const portraitsPath = path.resolve(
      projectRoot,
      'data',
      'catalog',
      'versions',
      key,
      'portraits.json',
    );
    if (!isFile(portraitsPath)) {
      errors.push(`Missing Catalog portraits snapshot: ${slash(portraitsPath)}`);
      continue;
    }
    if (isInsideGitWorkTree(projectRoot) && !isGitTracked(projectRoot, portraitsPath)) {
      errors.push(`Catalog portraits snapshot is not tracked: ${slash(portraitsPath)}`);
    }
    try {
      decodePortraitsJson(
        JSON.parse(fs.readFileSync(portraitsPath, 'utf8')) as unknown,
        slash(path.relative(projectRoot, portraitsPath)),
      );
    } catch (error) {
      errors.push(error instanceof Error ? error.message : `Invalid portraits snapshot: ${key}`);
    }
  }
  return errors;
}

export function validateRegistryAndPolicy(
  projectRoot: string,
  registry: readonly CatalogVersionRegistryEntry[],
  policy: CatalogVersionPolicyInput,
): string[] {
  const errors: string[] = [];
  const keys = registry.map(({ key }) => key);
  const labels = registry.map(({ label }) => label);
  const coreVersions = registry.map(({ coreVersion }) => coreVersion);
  const sourcePaths = registry.map(({ key, sourceFile }) => (
    path.resolve(projectRoot, 'data', 'catalog', 'versions', key, sourceFile)
  ));

  collectDuplicates(keys).forEach((key) => errors.push(`Registry key is duplicated: ${key}`));
  collectDuplicates(labels).forEach((label) => errors.push(`Registry label is duplicated: ${label}`));
  collectDuplicates(coreVersions).forEach((coreVersion) => (
    errors.push(`Registry core version is duplicated: ${coreVersion}`)
  ));
  collectDuplicates(sourcePaths).forEach((sourcePath) => (
    errors.push(`Registry source path is duplicated: ${sourcePath}`)
  ));

  const versionsRoot = path.resolve(projectRoot, 'data', 'catalog', 'versions');
  for (const registration of registry) {
    if (!/^v\d+$/u.test(registration.key)) {
      errors.push(`Registry key is invalid: ${registration.key}`);
    }
    if (!isCanonicalCoreVersion(registration.coreVersion)) {
      errors.push(`Registry core version is invalid: ${registration.coreVersion}`);
    }
    const versionRoot = path.resolve(versionsRoot, registration.key);
    const sourcePath = path.resolve(versionRoot, registration.sourceFile);
    if (!isPathInside(versionRoot, sourcePath)) {
      errors.push(
        `Registry source file escapes its version directory: ${registration.key} ${registration.sourceFile}`,
      );
    }
  }

  for (let index = 1; index < registry.length; index += 1) {
    const previous = registry[index - 1]!;
    const current = registry[index]!;
    if (
      isCanonicalCoreVersion(previous.coreVersion)
      && isCanonicalCoreVersion(current.coreVersion)
      && semver.compare(previous.coreVersion, current.coreVersion) >= 0
    ) {
      errors.push(`Registry must be ordered old-to-new: ${previous.key} precedes ${current.key}`);
    }
  }

  const registered = new Set(keys);
  const published = [...policy.published];
  collectDuplicates(published).forEach((key) => errors.push(`Policy published key is duplicated: ${key}`));

  let previousRegistryIndex = -1;
  for (const key of published) {
    const registryIndex = keys.indexOf(key);
    if (registryIndex < 0) {
      errors.push(`Policy publishes an unregistered version: ${key}`);
      continue;
    }
    if (registryIndex <= previousRegistryIndex) {
      errors.push(`Policy published versions must preserve Registry old-to-new order: ${key}`);
    }
    previousRegistryIndex = registryIndex;
  }

  for (const [name, value] of [
    ['default', policy.default],
    ['termIndexLatest', policy.termIndexLatest],
  ] as const) {
    if (!registered.has(value)) errors.push(`Policy ${name} is not registered: ${value}`);
    if (!published.includes(value)) errors.push(`Policy ${name} is not published: ${value}`);
  }

  for (const registration of registry) {
    const sourcePath = path.resolve(
      projectRoot,
      'data',
      'catalog',
      'versions',
      registration.key,
      registration.sourceFile,
    );
    if (!isFile(sourcePath)) {
      errors.push(`Missing Catalog source: ${slash(sourcePath)}`);
    } else {
      errors.push(...validateCatalogSourceCoreVersion(
        sourcePath,
        registration.key,
        registration.coreVersion,
      ));
    }

    const termSummariesPath = path.resolve(
      projectRoot,
      'data',
      'catalog',
      'versions',
      registration.key,
      'term-summaries.json',
    );
    if (!isFile(termSummariesPath)) {
      errors.push(`Missing Catalog term summaries: ${slash(termSummariesPath)}`);
    }
  }

  return errors;
}

export function validateGeneratedCoverage(
  projectRoot: string,
  registry: readonly Pick<CatalogVersionRegistryEntry, 'key'>[],
): string[] {
  const errors: string[] = [];
  const expectedKeys = registry.map(({ key }) => key);
  const generatedRoot = path.resolve(projectRoot, 'generated', 'catalog');

  for (const key of expectedKeys) {
    if (!fs.existsSync(path.join(generatedRoot, key))) {
      errors.push(`Generated Catalog directory is missing Registry version: ${key}`);
    }
  }

  for (const [filename, exportName] of GENERATED_MANIFEST_EXPORTS) {
    const pathname = path.join(generatedRoot, filename);
    if (!fs.existsSync(pathname)) {
      errors.push(`Missing generated Catalog manifest: ${slash(pathname)}`);
      continue;
    }
    const actualKeys = readObjectExportKeys(pathname, exportName);
    if (!actualKeys) {
      errors.push(`Generated manifest ${filename} does not export ${exportName}`);
      continue;
    }
    const missing = expectedKeys.filter((key) => !actualKeys.includes(key));
    const unexpected = actualKeys.filter((key) => !expectedKeys.includes(key));
    if (missing.length > 0) {
      errors.push(`Generated manifest ${exportName} is missing: ${missing.join(', ')}`);
    }
    if (unexpected.length > 0) {
      errors.push(`Generated manifest ${exportName} has unregistered keys: ${unexpected.join(', ')}`);
    }
  }

  return errors;
}

export function validateProductionVersionFacts(
  projectRoot: string,
  registeredKeys: readonly string[],
  publishedKeys: readonly string[] = registeredKeys,
): string[] {
  const errors: string[] = [];
  const guardedVersionMaps = uniqueVersionKeySets([registeredKeys, publishedKeys]);
  for (const sourceRoot of ['apps', 'packages', 'scripts', 'tooling']) {
    const absoluteRoot = path.resolve(projectRoot, sourceRoot);
    if (!fs.existsSync(absoluteRoot)) continue;
    for (const pathname of listProductionSourceFiles(absoluteRoot)) {
      const relative = slash(path.relative(projectRoot, pathname));
      if (isVersionFactOwner(relative)) continue;

      const text = fs.readFileSync(pathname, 'utf8');
      const sourceFile = ts.createSourceFile(
        pathname,
        text,
        ts.ScriptTarget.Latest,
        true,
        pathname.endsWith('x') ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
      );
      let reportedFullMap = false;
      let reportedCapability = false;

      const visit = (node: ts.Node): void => {
        if (!reportedFullMap) {
          const propertyKeys = readVersionMapPropertyNames(node);
          if (guardedVersionMaps.some((keys) => keys.every((key) => propertyKeys.includes(key)))) {
            errors.push(`${relative} duplicates the complete Catalog version map`);
            reportedFullMap = true;
          }
        }

        if (!reportedCapability && isCapabilityDecisionNode(node, sourceFile)) {
          errors.push(`${relative} derives a capability from a concrete Catalog version`);
          reportedCapability = true;
        }
        ts.forEachChild(node, visit);
      };
      visit(sourceFile);
    }
  }
  return errors;
}

function uniqueVersionKeySets(keySets: readonly (readonly string[])[]): string[][] {
  const unique = new Map<string, string[]>();
  for (const keys of keySets) {
    const normalized = [...new Set(keys)];
    if (normalized.length <= 1) continue;
    unique.set(normalized.join('\0'), normalized);
  }
  return [...unique.values()];
}

function readVersionMapPropertyNames(node: ts.Node): string[] {
  const properties = ts.isObjectLiteralExpression(node)
    ? node.properties
    : ts.isInterfaceDeclaration(node) || ts.isTypeLiteralNode(node)
      ? node.members
      : [];
  return properties
    .map(readPropertyName)
    .filter((key): key is string => Boolean(key));
}

function isCanonicalCoreVersion(value: string): boolean {
  return /^\d+\.\d+\.\d+$/u.test(value) && semver.valid(value) === value;
}

function validateCatalogSourceCoreVersion(
  sourcePath: string,
  key: string,
  expectedCoreVersion: string,
): string[] {
  let source: unknown;
  try {
    source = JSON.parse(fs.readFileSync(sourcePath, 'utf8')) as unknown;
  } catch {
    return [`Catalog source is not valid JSON: ${key}`];
  }

  const decoded = catalogSourceNameSchema.safeParse(source);
  if (!decoded.success) {
    return [`Catalog source data.name is missing or invalid: ${key}`];
  }

  const extraction = extractDaoYuanCoreVersion(decoded.data.data.name);
  if (!extraction.success) {
    return [`Catalog source data.name has no canonical DaoYuan core version: ${key}`];
  }
  const { coreVersion: sourceCoreVersion } = extraction;
  if (sourceCoreVersion !== expectedCoreVersion) {
    return [
      `Catalog source core version mismatch for ${key}: expected ${expectedCoreVersion}, received ${sourceCoreVersion}`,
    ];
  }
  return [];
}

function collectDuplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicates = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicates.add(value);
    seen.add(value);
  }
  return [...duplicates];
}

function readObjectExportKeys(pathname: string, exportName: string): string[] | undefined {
  const sourceFile = ts.createSourceFile(
    pathname,
    fs.readFileSync(pathname, 'utf8'),
    ts.ScriptTarget.Latest,
    true,
    ts.ScriptKind.TS,
  );
  for (const statement of sourceFile.statements) {
    if (!ts.isVariableStatement(statement)) continue;
    for (const declaration of statement.declarationList.declarations) {
      if (!ts.isIdentifier(declaration.name) || declaration.name.text !== exportName) continue;
      const initializer = declaration.initializer && unwrapExpression(declaration.initializer);
      if (!initializer || !ts.isObjectLiteralExpression(initializer)) return undefined;
      return initializer.properties
        .map(readPropertyName)
        .filter((key): key is string => Boolean(key));
    }
  }
  return undefined;
}

function unwrapExpression(expression: ts.Expression): ts.Expression {
  if (
    ts.isAsExpression(expression)
    || ts.isSatisfiesExpression(expression)
    || ts.isParenthesizedExpression(expression)
    || ts.isTypeAssertionExpression(expression)
  ) return unwrapExpression(expression.expression);
  return expression;
}

function readPropertyName(property: ts.NamedDeclaration): string | undefined {
  const name = property.name;
  if (!name) return undefined;
  if (ts.isIdentifier(name) || ts.isStringLiteralLike(name) || ts.isNumericLiteral(name)) {
    return name.text;
  }
  return undefined;
}

function listProductionSourceFiles(root: string): string[] {
  const results: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (
        entry.name.startsWith('.')
        || entry.name === 'node_modules'
        || (entry.isDirectory() && NON_AUTHORITATIVE_SOURCE_DIRECTORIES.has(entry.name))
      ) continue;
      const pathname = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(pathname);
      } else if (
        PRODUCTION_SOURCE_EXTENSIONS.has(path.extname(entry.name))
        && !/\.(?:test|spec)\.[cm]?[jt]sx?$/u.test(entry.name)
      ) {
        results.push(pathname);
      }
    }
  };
  visit(root);
  return results;
}

function isVersionFactOwner(relative: string): boolean {
  return relative === 'packages/catalog/src/versioning/registry.ts'
    || relative === 'packages/catalog/src/versioning/policy.ts';
}

function isCapabilityDecisionNode(node: ts.Node, sourceFile: ts.SourceFile): boolean {
  if (
    ts.isCallExpression(node)
    && ts.isPropertyAccessExpression(node.expression)
    && node.expression.name.text === 'indexOf'
    && node.arguments.some(isConcreteVersionLiteral)
  ) return true;

  if (!ts.isFunctionDeclaration(node) && !ts.isVariableDeclaration(node)) return false;
  const name = ts.isFunctionDeclaration(node)
    ? node.name?.text ?? ''
    : ts.isIdentifier(node.name) ? node.name.text : '';
  if (!/(?:capabil|portrait.*variant|supports.*portrait)/iu.test(name)) return false;
  const nodeText = node.getText(sourceFile);
  return /['"]v\d+['"]/u.test(nodeText)
    && /(?:===|!==|>=|<=|>|<|indexOf|includes)/u.test(nodeText);
}

function isConcreteVersionLiteral(node: ts.Node): boolean {
  return ts.isStringLiteralLike(node) && /^v\d+$/u.test(node.text);
}

function slash(value: string): string {
  return value.replaceAll(path.sep, '/');
}

function isPathInside(root: string, candidate: string): boolean {
  const relative = path.relative(root, candidate);
  return relative.length > 0
    && relative !== '..'
    && !relative.startsWith(`..${path.sep}`)
    && !path.isAbsolute(relative);
}

function isFile(pathname: string): boolean {
  return fs.existsSync(pathname) && fs.statSync(pathname).isFile();
}

function isInsideGitWorkTree(projectRoot: string): boolean {
  try {
    return execFileSync(
      'git',
      ['-C', projectRoot, 'rev-parse', '--is-inside-work-tree'],
      { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] },
    ).trim() === 'true';
  } catch {
    return false;
  }
}

function isGitTracked(projectRoot: string, pathname: string): boolean {
  try {
    execFileSync(
      'git',
      ['-C', projectRoot, 'ls-files', '--error-unmatch', path.relative(projectRoot, pathname)],
      { stdio: ['ignore', 'ignore', 'ignore'] },
    );
    return true;
  } catch {
    return false;
  }
}

function main(): void {
  const errors = validateCatalogVersions();
  if (errors.length > 0) {
    console.error(`Catalog version validation failed:\n${errors.map((error) => `- ${error}`).join('\n')}`);
    process.exitCode = 1;
    return;
  }
  console.log('Catalog version validation passed.');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
