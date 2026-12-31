import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import ts from 'typescript';
import * as z from 'zod';
import {
  CATALOG_VERSION_POLICY,
  CATALOG_VERSION_REGISTRY,
  type CatalogVersionRegistration,
} from '@daoyuan/content/versioning';
import type { VersionDefinitions } from '@daoyuan/content/versioning/card-identity';
import { extractDaoYuanCoreVersion } from '@daoyuan/content/versioning/core-version';
import { IMAGE_DISCOVERY_MODES } from '@daoyuan/data/extraction-config';
import {
  catalogDataCardSourcePath,
  catalogDataPackageRoot,
  catalogInputPath,
  catalogSeriesPath,
  generatedCatalogPath,
  monorepoRoot,
} from '@daoyuan/data/paths';
import { imageIndexSchemaV2 } from '@daoyuan/content/images';
import { validateWikiVersionPolicy } from '@daoyuan/data/version-definitions';

export type CatalogVersionValidationOptions = {
  projectRoot?: string;
  productionRoot?: string;
  registry?: readonly CatalogVersionRegistration[];
  policy?: VersionDefinitions['catalogPolicy'];
  scanProductionSources?: boolean;
};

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
const imageDiscoverySchema = z.enum(IMAGE_DISCOVERY_MODES);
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
  registry: readonly Pick<CatalogVersionRegistration, 'key'>[],
): string[] {
  const settingsPath = catalogInputPath('extraction-settings.json', projectRoot);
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
        `Catalog image discovery for ${key} must be legacy or images-json`,
      );
      continue;
    }
    const imageDiscovery = parsedBucket?.data.imageDiscovery ?? defaultDiscovery;
    if (imageDiscovery === 'legacy') continue;

    const imagesPath = catalogSeriesPath(key, 'images.json', projectRoot);
    if (!isFile(imagesPath)) {
      errors.push(`Missing Catalog images snapshot: ${slash(imagesPath)}`);
      continue;
    }
    if (isInsideGitWorkTree(projectRoot) && !isGitTracked(projectRoot, imagesPath)) {
      errors.push(`Catalog images snapshot is not tracked: ${slash(imagesPath)}`);
    }
    try {
      const imageInput: unknown = JSON.parse(fs.readFileSync(imagesPath, 'utf8'));
      if (!imageIndexSchemaV2.safeParse(imageInput).success) {
        errors.push(`${slash(path.relative(projectRoot, imagesPath))} must be a valid ImageIndex v2 document`);
      }
    } catch (error) {
      errors.push(error instanceof Error ? error.message : `Invalid images snapshot: ${key}`);
    }
  }
  return errors;
}

export function validateRegistryAndPolicy(
  projectRoot: string,
  registry: readonly CatalogVersionRegistration[],
  policy: VersionDefinitions['catalogPolicy'],
): string[] {
  const errors = validateWikiVersionPolicy(registry, policy);

  for (const registration of registry) {
    const sourcePath = catalogDataCardSourcePath(registration.coreVersion, projectRoot);
    if (!isFile(sourcePath)) {
      errors.push(`Missing Catalog source: ${slash(sourcePath)}`);
    } else {
      errors.push(...validateCatalogSourceCoreVersion(
        sourcePath,
        registration.key,
        registration.coreVersion,
      ));
    }

    const termSummariesPath = catalogSeriesPath(registration.key, 'term-summaries.json', projectRoot);
    if (!isFile(termSummariesPath)) {
      errors.push(`Missing Catalog term summaries: ${slash(termSummariesPath)}`);
    }
  }

  return errors;
}

export function validateGeneratedCoverage(
  projectRoot: string,
  registry: readonly Pick<CatalogVersionRegistration, 'key'>[],
): string[] {
  const errors: string[] = [];
  const expectedKeys = registry.map(({ key }) => key);
  const generatedRoot = generatedCatalogPath(projectRoot);

  for (const key of expectedKeys) {
    if (!fs.existsSync(path.join(generatedRoot, key))) {
      errors.push(`Generated Catalog directory is missing Registry version: ${key}`);
    }
  }

  if (fs.existsSync(generatedRoot)) {
    for (const entry of fs.readdirSync(generatedRoot, { withFileTypes: true })) {
      if (entry.isDirectory() && !expectedKeys.includes(entry.name)) {
        errors.push(`Generated Catalog directory is not a Registry version: ${entry.name}`);
      }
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
  return relative === 'packages/content/src/versioning/definitions.ts';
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
    // Git exits with an error outside a work tree.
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
    // Git exits with an error for an untracked file.
    return false;
  }
}
