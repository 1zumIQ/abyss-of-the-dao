import fs from 'node:fs';
import path from 'node:path';
import { builtinModules, createRequire } from 'node:module';
import type {
  ModuleBoundaryConfig,
  ModuleRuntimeKind,
} from './config';
import type { ImportGraph, ImportGraphNode } from '@daoyuan/build-analysis/import-graph';
import { projectRelativePath } from '@daoyuan/build-analysis/import-graph';
import {
  buildImportPolicy,
  createAreaLookup,
  checkForbiddenImport,
  checkImportPolicy,
  importsPackage,
  normalizeProjectPath,
  type ImportPolicyRuleId,
} from './import-policy';

export type BoundaryRuleId =
  | 'route-inbound-import'
  | 'file-cycle'
  | 'module-cycle'
  | 'client-runtime-poisoning'
  | 'entry-closure'
  | 'invalid-boundary-config'
  | 'retired-source-root'
  | 'unowned-src-root'
  | 'unregistered-strict-source'
  | 'missing-public-entry'
  | 'missing-stylesheet'
  | 'deep-import'
  | 'disallowed-entry-edge'
  | 'forbidden-import'
  | 'unused-entry-edge'
  | 'unused-public-entry'
  | 'owned-source-imports-unowned'
  | 'private-area-import'
  | 'runtime-boundary';

export type BoundaryIssue = {
  rule: BoundaryRuleId;
  message: string;
  from?: string;
  to?: string;
};

export type BoundaryReport = {
  issues: readonly BoundaryIssue[];
  sourceFileCount: number;
};

export type SourceArea = {
  id: string;
  sourceRoot: string;
  runtimeKind: ModuleRuntimeKind;
  publicEntries?: readonly {
    entryFile: string;
    importPath: string;
  }[];
};

const cliRuleByVerdict: Record<ImportPolicyRuleId, BoundaryRuleId> = {
  'disallowed-entry-edge': 'disallowed-entry-edge',
  'forbidden-import': 'forbidden-import',
  'deep-import': 'deep-import',
  'private-area-import': 'private-area-import',
  'owned-source-imports-unowned': 'owned-source-imports-unowned',
  'unregistered-strict-source': 'unregistered-strict-source',
  'app-import': 'owned-source-imports-unowned',
  'test-support': 'deep-import',
  'unowned-source': 'owned-source-imports-unowned',
};

const serverSensitiveImports = new Set([
  'server-only',
  'next/server',
  'next/headers',
  'next/cache',
  'next/og',
]);
const nodeBuiltins = new Set([...builtinModules, ...builtinModules.map((name) => `node:${name}`)]);
const routeConventionNames = new Set([
  'layout',
  'page',
  'loading',
  'not-found',
  'error',
  'global-error',
  'route',
  'template',
  'default',
]);

/**
 * `toolingGraph` holds non-deployed app tooling. The import policy holds it to
 * public entries, so its imports keep entries in use, but its sources are not
 * themselves checked.
 */
export function evaluateModuleBoundaries(
  graph: ImportGraph,
  config: ModuleBoundaryConfig,
  toolingGraph?: ImportGraph,
): BoundaryReport {
  const issues: BoundaryIssue[] = [];
  const configIssues = validateConfig(graph, config);
  issues.push(...configIssues);

  issues.push(...findRouteInboundImports(graph));
  issues.push(...findFileCycles(graph));
  issues.push(...findModuleCycles(graph, config));
  issues.push(...findClientRuntimePoisoning(graph));
  issues.push(...findMissingStylesheets(graph));
  if (configIssues.length === 0) {
    const { expanded, patternEntryFiles } = expandEntryPatterns(graph, config);
    const areaOf = createAreaLookup(createSourceAreas(expanded));
    issues.push(...findStrictArchitectureIssues(graph, expanded, areaOf));
    issues.push(...findEntryClosureViolations(graph, expanded));
    issues.push(...findUnusedEntryEdges(graph, expanded, areaOf));
    issues.push(...findUnusedPublicEntries(
      toolingGraph ? [graph, toolingGraph] : [graph],
      expanded,
      patternEntryFiles,
      areaOf,
    ));
  }

  return {
    issues: sortIssues(deduplicateIssues(issues)),
    sourceFileCount: graph.nodes.size,
  };
}

/**
 * Expands each pattern entry (an App `imports` pattern key) into the
 * production sources of its area that the pattern matches, each under the
 * specifier that reaches it; a pattern that matches none stays, so it is
 * reported missing. Exact entries win over the pattern for the same file.
 * The expanded files are returned apart: package.json, not the registry,
 * exposes them, so they need no import from outside their area.
 */
export function expandEntryPatterns(
  graph: ImportGraph,
  config: ModuleBoundaryConfig,
): { expanded: ModuleBoundaryConfig; patternEntryFiles: ReadonlySet<string> } {
  const patternEntryFiles = new Set<string>();
  if (!config.publicEntries.some((entry) => publicEntriesOf(entry).some(isPatternEntry))) {
    return { expanded: config, patternEntryFiles };
  }
  const areaOf = createAreaLookup(createSourceAreas(config));
  const sources = [...graph.nodes.values()].map((node) => projectRelativePath(graph, node.file));
  // The files each declared pattern stands for, keyed by entry and pattern.
  const expandedPatterns = new Map<string, string[]>();
  const publicEntries = config.publicEntries.map((entry) => {
    const declared = publicEntriesOf(entry);
    if (!declared.some(isPatternEntry)) return entry;
    const byFile = new Map(declared
      .filter((publicEntry) => !isPatternEntry(publicEntry))
      .map((publicEntry) => [normalizeProjectPath(publicEntry.entryFile), publicEntry]));
    for (const pattern of declared.filter(isPatternEntry)) {
      const [prefix, suffix] = normalizeProjectPath(pattern.entryFile).split('*') as [string, string];
      const matched = sources.filter((file) => (
        file.startsWith(prefix)
        && file.endsWith(suffix)
        && file.length >= prefix.length + suffix.length
        && areaOf(file)?.id === entry.id
      ));
      if (matched.length === 0) byFile.set(pattern.entryFile, pattern);
      expandedPatterns.set(`${entry.id}\0${pattern.entryFile}`, matched.length === 0 ? [pattern.entryFile] : matched);
      for (const file of matched) {
        if (byFile.has(file)) continue;
        byFile.set(file, {
          entryFile: file,
          importPath: pattern.importPath.replace('*', file.slice(prefix.length, file.length - suffix.length)),
        });
        patternEntryFiles.add(file);
      }
    }
    const [main, ...additionalEntries] = [...byFile.values()];
    return { ...entry, entryFile: main.entryFile, importPath: main.importPath, additionalEntries };
  });
  return {
    expanded: {
      ...config,
      publicEntries,
      ...(config.entryClosures ? {
        // A closure keeps the entry files it selected, each pattern standing for its matches.
        entryClosures: config.entryClosures.map((closure) => ({
          ...closure,
          entryFiles: [...new Set(closure.entryFiles.flatMap((file) => (
            expandedPatterns.get(`${closure.entryId}\0${file}`) ?? [file]
          )))],
        })),
      } : {}),
    },
    patternEntryFiles,
  };
}

function isPatternEntry({ entryFile }: { entryFile: string }): boolean {
  return entryFile.includes('*');
}

function findModuleCycles(
  graph: ImportGraph,
  config: ModuleBoundaryConfig,
): BoundaryIssue[] {
  return (config.acyclicModuleRoots ?? []).flatMap((rawRoot) => {
    const root = normalizeProjectPath(rawRoot);
    const adjacency = new Map<string, Set<string>>();

    for (const node of graph.nodes.values()) {
      const sourcePath = projectRelativePath(graph, node.file);
      const sourceModule = immediateModuleUnderRoot(sourcePath, root);
      if (!sourceModule) continue;
      if (!adjacency.has(sourceModule)) adjacency.set(sourceModule, new Set());

      for (const edge of node.imports) {
        if (edge.typeOnly || !edge.to) continue;
        const targetModule = immediateModuleUnderRoot(
          projectRelativePath(graph, edge.to),
          root,
        );
        if (!targetModule || targetModule === sourceModule) continue;
        adjacency.get(sourceModule)?.add(targetModule);
      }
    }

    const runtimeAdjacency = new Map(
      [...adjacency].map(([module, targets]) => [module, [...targets].sort()]),
    );
    return stronglyConnectedComponents(runtimeAdjacency)
      .filter((component) => component.length > 1)
      .map((component) => {
        const modules = [...component].sort();
        return {
          rule: 'module-cycle' as const,
          from: `${root}/${modules[0]}`,
          to: `${root}/${modules.at(-1)}`,
          message: `Runtime module strongly connected component: ${modules.join(', ')}.`,
        };
      });
  });
}

function immediateModuleUnderRoot(file: string, root: string): string | null {
  const prefix = `${root}/`;
  if (!file.startsWith(prefix)) return null;
  const [module] = file.slice(prefix.length).split('/');
  return module || null;
}

function findRouteInboundImports(graph: ImportGraph): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  for (const node of graph.nodes.values()) {
    for (const edge of node.imports) {
      if (!edge.to || !isNextRouteConventionFile(graph, edge.to)) continue;
      issues.push({
        rule: 'route-inbound-import',
        from: projectRelativePath(graph, node.file),
        to: projectRelativePath(graph, edge.to),
        message: `Production source imports a Next.js route convention file at line ${edge.line}.`,
      });
    }
  }
  return issues;
}

/**
 * No typecheck, lint or unit test reads a stylesheet's contents, so Turbo's
 * `transit` chain leaves stylesheets out and a stylesheet edit reruns only its
 * owner's tasks. Vite and esbuild still resolve each stylesheet that source
 * imports, so a missing one fails here, where every stylesheet is an input,
 * whatever dependents' cached results replay.
 */
function findMissingStylesheets(graph: ImportGraph): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  for (const node of graph.nodes.values()) {
    for (const edge of node.imports) {
      if (edge.to || !edge.specifier.endsWith('.css') || resolvesInstalledFile(node.file, edge.specifier)) continue;
      issues.push({
        rule: 'missing-stylesheet',
        from: projectRelativePath(graph, node.file),
        to: edge.specifier,
        message: `Imported stylesheet at line ${edge.line} does not exist.`,
      });
    }
  }
  return issues;
}

/** Whether Node resolves the specifier, which an installed package's stylesheet does. */
function resolvesInstalledFile(containingFile: string, specifier: string): boolean {
  try {
    createRequire(containingFile).resolve(specifier);
    return true;
  } catch {
    return false;
  }
}

function findClientRuntimePoisoning(graph: ImportGraph): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  const clientRoots = [...graph.nodes.values()].filter((node) => node.directives.has('use client'));
  const safe = new Set<ImportGraphNode>();
  for (const root of clientRoots) {
    if (safe.has(root)) continue;
    const queue = [root];
    const parents = new Map<ImportGraphNode, ImportGraphNode | undefined>([[root, undefined]]);
    let poisoned = false;
    for (let head = 0; head < queue.length; head++) {
      const current = queue[head]!;
      const poison = runtimePoison(current);
      if (poison.length > 0) {
        poisoned = true;
        const chain = [];
        for (let node: ImportGraphNode | undefined = current; node; node = parents.get(node)) {
          chain.push(projectRelativePath(graph, node.file));
        }
        issues.push({
          rule: 'client-runtime-poisoning',
          from: projectRelativePath(graph, root.file),
          to: projectRelativePath(graph, current.file),
          message: `${poison.join(', ')} reached through ${chain.reverse().join(' -> ')}.`,
        });
        continue;
      }

      for (const edge of current.imports) {
        if (edge.typeOnly || !edge.to) continue;
        const target = graph.nodes.get(edge.to);
        if (!target || parents.has(target) || safe.has(target) || target.directives.has('use server')) continue;
        parents.set(target, current);
        queue.push(target);
      }
    }
    // A clean traversal proves every reachable node safe, including cycles.
    if (!poisoned) for (const node of queue) safe.add(node);
  }
  return issues;
}

/**
 * Walks each entry closure's value imports from its entry files, following
 * dynamic imports and skipping type-only ones. A file outside every allowed
 * root is reported and not walked further; a forbidden package is reported
 * before resolution, like checkForbiddenImport.
 */
function findEntryClosureViolations(
  graph: ImportGraph,
  config: ModuleBoundaryConfig,
): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  for (const closure of config.entryClosures ?? []) {
    const roots = closure.allowedRoots.map(normalizeProjectPath);
    const inside = (file: string) => roots.some((root) => isUnderRoot(file, root));
    const reportOutside = (entryFile: string, file: string, chain: readonly string[]) => issues.push({
      rule: 'entry-closure',
      from: entryFile,
      to: file,
      message: `${closure.entryId} closure reaches ${file} outside ${roots.join(', ')} through ${chain.join(' -> ')}.`,
    });

    for (const rawEntryFile of closure.entryFiles) {
      const entryFile = normalizeProjectPath(rawEntryFile);
      const entry = graph.nodes.get(path.resolve(graph.projectRoot, entryFile));
      if (!entry) continue;
      if (!inside(entryFile)) {
        reportOutside(entryFile, entryFile, [entryFile]);
        continue;
      }
      const queue: Array<{ node: ImportGraphNode; chain: string[] }> = [{ node: entry, chain: [entryFile] }];
      const visited = new Set<string>([entry.file]);
      const reported = new Set<string>();
      while (queue.length > 0) {
        const current = queue.shift()!;
        for (const edge of current.node.imports) {
          if (edge.typeOnly) continue;
          const forbidden = closure.forbiddenPackages
            .find((packageName) => importsPackage(edge.specifier, packageName));
          if (forbidden) {
            if (!reported.has(edge.specifier)) {
              reported.add(edge.specifier);
              issues.push({
                rule: 'entry-closure',
                from: entryFile,
                to: edge.specifier,
                message: `${closure.entryId} closure imports forbidden package ${edge.specifier} through ${current.chain.join(' -> ')} (forbidden by ${closure.declaredBy}).`,
              });
            }
            continue;
          }
          if (!edge.to || visited.has(edge.to)) continue;
          visited.add(edge.to);
          const targetPath = projectRelativePath(graph, edge.to);
          const chain = [...current.chain, targetPath];
          if (!inside(targetPath)) {
            reportOutside(entryFile, targetPath, chain);
            continue;
          }
          const target = graph.nodes.get(edge.to);
          if (target) queue.push({ node: target, chain });
        }
      }
    }
  }
  return issues;
}

function isPublicEnvironmentValue(name: string): boolean {
  // Vinext inlines this public build identity in both browser and server bundles.
  return name === 'NODE_ENV' || name === '__VINEXT_BUILD_ID' || name.startsWith('NEXT_PUBLIC_');
}

function runtimePoison(node: ImportGraphNode): string[] {
  const reasons: string[] = [];
  for (const edge of node.imports) {
    if (edge.typeOnly) continue;
    if (isServerSensitiveSpecifier(edge.specifier)) reasons.push(`server import ${edge.specifier}`);
  }
  for (const name of node.environmentVariables) {
    if (!isPublicEnvironmentValue(name)) reasons.push(`private env ${name}`);
  }
  if (node.hasDynamicEnvironmentAccess) reasons.push('dynamic process.env access');
  return [...new Set(reasons)];
}

function findFileCycles(graph: ImportGraph): BoundaryIssue[] {
  const adjacency = new Map<string, string[]>();
  for (const node of graph.nodes.values()) {
    adjacency.set(node.file, node.imports
      .map((edge) => edge.to)
      .filter((target): target is string => Boolean(target && graph.nodes.has(target))));
  }

  const components = stronglyConnectedComponents(adjacency);
  return components
    .filter((component) => component.length > 1 || adjacency.get(component[0])?.includes(component[0]))
    .map((component) => {
      const files = component.map((file) => projectRelativePath(graph, file)).sort();
      return {
        rule: 'file-cycle' as const,
        from: files[0],
        to: files.at(-1),
        message: `Circular file dependency: ${files.join(' -> ')}.`,
      };
    });
}

function findStrictArchitectureIssues(
  graph: ImportGraph,
  config: ModuleBoundaryConfig,
  areaOf: (file: string) => SourceArea | undefined,
): BoundaryIssue[] {
  const issues: BoundaryIssue[] = findUnownedSrcTopLevelRoots(graph, config);
  const policy = buildImportPolicy(config);

  for (const entry of config.publicEntries) {
    for (const publicEntry of publicEntriesOf(entry)) {
      if (!graph.nodes.has(path.resolve(graph.projectRoot, publicEntry.entryFile))) {
        issues.push({
          rule: 'missing-public-entry',
          from: publicEntry.entryFile,
          message: isPatternEntry(publicEntry)
            ? `Registered public entry pattern of ${entry.id} matches no production source of the area.`
            : `Registered public entry ${entry.id} does not exist.`,
        });
      }
    }
  }

  for (const node of graph.nodes.values()) {
    const sourcePath = projectRelativePath(graph, node.file);
    if (isRetiredPath(sourcePath, config)) {
      issues.push({
        rule: 'retired-source-root',
        from: sourcePath,
        message: 'Source remains under a retired pre-modular ownership root.',
      });
      continue;
    }
    const sourceArea = areaOf(sourcePath);
    const sourceIsApp = isAppPath(sourcePath);
    if (isStrictPath(sourcePath, config) && !sourceArea) {
      issues.push({
        rule: 'unregistered-strict-source',
        from: sourcePath,
        message: 'Source under a strict architecture root is not owned by a registered entry or private area.',
      });
      continue;
    }
    if (sourceArea) issues.push(...validateAreaRuntime(graph, node, sourceArea));

    for (const edge of node.imports) {
      const forbidden = checkForbiddenImport(policy, sourcePath, edge.specifier);
      if (!forbidden.allowed) {
        issues.push({ rule: 'forbidden-import', from: sourcePath, to: edge.specifier, message: forbidden.detail });
        continue;
      }
      if (!edge.to) continue;
      const targetPath = projectRelativePath(graph, edge.to);
      const targetArea = areaOf(targetPath);
      if (targetArea) {
        issues.push(...validateRuntimeEdge(node, sourceArea, targetArea, sourcePath, targetPath));
      }

      const verdict = checkImportPolicy(policy, {
        sourcePath,
        targetPath,
        specifier: edge.specifier,
        sourceIsTest: false,
        sourceIsE2e: false,
      });
      if (verdict.allowed) continue;
      const isUnownedExternalConsumer = !sourceArea && !sourceIsApp;
      if (
        verdict.rule === 'unowned-source' && isUnownedExternalConsumer
      ) continue;
      issues.push({
        rule: cliRuleByVerdict[verdict.rule],
        from: sourcePath,
        to: targetPath,
        message: verdict.detail,
      });
    }
  }
  return issues;
}

function findUnownedSrcTopLevelRoots(
  graph: ImportGraph,
  config: ModuleBoundaryConfig,
): BoundaryIssue[] {
  const srcRoot = path.join(graph.projectRoot, 'src');
  if (!fs.existsSync(srcRoot)) return [];
  const allowedRoots = new Set(config.srcTopLevelRoots.map(normalizeProjectPath));
  return fs.readdirSync(srcRoot, { withFileTypes: true })
    .flatMap<BoundaryIssue>((entry): BoundaryIssue[] => {
      if (entry.name.startsWith('.')) return [];
      const projectPath = `src/${entry.name}`;
      if (allowedRoots.has(projectPath)) return [];
      const filesystemFiles = entry.isDirectory()
        ? collectFilesystemFiles(path.join(srcRoot, entry.name), graph.projectRoot)
        : [projectPath];
      if (filesystemFiles.length === 0) return [];
      if (isRetiredPath(projectPath, config)) {
        return filesystemFiles.map((retiredPath) => ({
          rule: 'retired-source-root' as const,
          from: retiredPath,
          message: 'Source remains under a retired pre-modular ownership root.',
        }));
      }
      return [{
        rule: 'unowned-src-root' as const,
        from: projectPath,
        message: 'Top-level src ownership is limited to app, modules, platform, shared, and generated.',
      }];
    });
}

function collectFilesystemFiles(root: string, projectRoot: string): string[] {
  const files: string[] = [];
  const visit = (directory: string): void => {
    for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
      if (entry.name.startsWith('.')) continue;
      const target = path.join(directory, entry.name);
      if (entry.isDirectory()) {
        visit(target);
      } else {
        files.push(normalizeProjectPath(path.relative(projectRoot, target)));
      }
    }
  };
  visit(root);
  return files;
}

function validateRuntimeEdge(
  sourceNode: ImportGraphNode,
  sourceArea: SourceArea | undefined,
  targetArea: SourceArea,
  sourcePath: string,
  targetPath: string,
): BoundaryIssue[] {
  const sourceKind = sourceArea?.runtimeKind
    ?? inferUnownedRuntimeKind(sourceNode, sourcePath);
  if (sourceKind && !isRuntimeEdgeCompatible(sourceKind, targetArea.runtimeKind)) {
    return [{
      rule: 'runtime-boundary',
      from: sourcePath,
      to: targetPath,
      message: `${sourceKind} source cannot import a ${targetArea.runtimeKind} entry, including through a type-only edge.`,
    }];
  }
  return [];
}

function inferUnownedRuntimeKind(
  sourceNode: ImportGraphNode,
  sourcePath: string,
): ModuleRuntimeKind | null {
  if (sourceNode.directives.has('use client')) return 'client';
  if (sourceNode.directives.has('use server')) return 'server';
  if (sourcePath.startsWith('scripts/')) return 'build';
  return null;
}

function isRuntimeEdgeCompatible(
  sourceKind: ModuleRuntimeKind,
  targetKind: ModuleRuntimeKind,
): boolean {
  switch (sourceKind) {
    case 'browser-safe':
      return targetKind === 'browser-safe';
    case 'client':
      return targetKind === 'browser-safe' || targetKind === 'client';
    case 'server':
      return targetKind === 'browser-safe'
        || targetKind === 'server'
        || targetKind === 'generated';
    case 'widget':
      return targetKind === 'browser-safe' || targetKind === 'widget';
    case 'build':
      return targetKind !== 'client';
    case 'generated':
      return targetKind === 'browser-safe' || targetKind === 'generated';
  }
}

function validateAreaRuntime(
  graph: ImportGraph,
  node: ImportGraphNode,
  area: SourceArea,
): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  const file = projectRelativePath(graph, node.file);
  const imports = node.imports.filter((edge) => !edge.typeOnly).map((edge) => edge.specifier);
  const privateEnvironment = [...node.environmentVariables]
    .filter((name) => !isPublicEnvironmentValue(name));

  if (area.runtimeKind === 'server' && !imports.includes('server-only')) {
    issues.push({ rule: 'runtime-boundary', from: file, message: 'Server source must import server-only.' });
  }
  if (
    area.runtimeKind === 'client'
    && isScriptModule(file)
    && area.publicEntries?.some(({ entryFile }) => entryFile === file)
    && !node.directives.has('use client')
  ) {
    issues.push({ rule: 'runtime-boundary', from: file, message: 'Client public entry must declare use client.' });
  }
  if (area.runtimeKind === 'browser-safe') {
    const invalid = imports.filter((specifier) => isServerSensitiveSpecifier(specifier)
      || specifier === 'react'
      || specifier.startsWith('react/'));
    if (invalid.length > 0 || privateEnvironment.length > 0 || node.hasDynamicEnvironmentAccess) {
      issues.push({ rule: 'runtime-boundary', from: file, message: 'Browser-safe source imports a server/React capability or private environment.' });
    }
  }
  if (area.runtimeKind === 'widget') {
    const invalid = imports.filter((specifier) => isServerSensitiveSpecifier(specifier)
      || specifier === 'react'
      || specifier.startsWith('react/')
      || specifier === 'react-dom'
      || specifier.startsWith('react-dom/')
      || specifier === 'next'
      || specifier.startsWith('next/'));
    if (invalid.length > 0 || privateEnvironment.length > 0 || node.hasDynamicEnvironmentAccess) {
      issues.push({ rule: 'runtime-boundary', from: file, message: 'Widget source imports React, Next, Node, server-only, or private environment.' });
    }
  }
  return issues;
}

function isScriptModule(file: string): boolean {
  return /\.[cm]?[jt]sx?$/u.test(file);
}

function validateConfig(graph: ImportGraph, config: ModuleBoundaryConfig): BoundaryIssue[] {
  const issues: BoundaryIssue[] = [];
  const publicEntries = config.publicEntries.flatMap(publicEntriesOf);
  const values = [
    ...duplicates([...config.publicEntries, ...config.privateAreas].map((area) => area.id))
      .map((id) => `duplicate area id ${id}`),
    ...duplicates(publicEntries.map((entry) => entry.importPath)).map((value) => `duplicate import path ${value}`),
    ...duplicates(publicEntries.map((entry) => entry.entryFile)).map((value) => `duplicate entry file ${value}`),
    ...duplicates([...config.publicEntries, ...config.privateAreas].map((area) => area.sourceRoot))
      .map((value) => `duplicate source root ${value}`),
    ...duplicates(config.retiredSourceRoots.map(normalizeProjectPath))
      .map((value) => `duplicate retired source root ${value}`),
    ...duplicates(config.srcTopLevelRoots.map(normalizeProjectPath))
      .map((value) => `duplicate src top-level root ${value}`),
    ...duplicates((config.acyclicModuleRoots ?? []).map(normalizeProjectPath))
      .map((value) => `duplicate acyclic module root ${value}`),
    ...duplicates(config.testSupportEntries.map((entry) => entry.id))
      .map((value) => `duplicate test support id ${value}`),
    ...duplicates(config.testSupportEntries.map((entry) => entry.importPath))
      .map((value) => `duplicate test support import path ${value}`),
    ...duplicates(config.allowedEntryEdges.map(({ from, to }) => `${from}\0${to}`))
      .map((value) => `duplicate allowed edge ${value.replace('\0', ' -> ')}`),
    ...duplicates(config.allowedEntryFamilies.map((family) => family.id))
      .map((value) => `duplicate allowed entry family id ${value}`),
  ];
  for (const value of values) {
    issues.push({ rule: 'invalid-boundary-config', message: value });
  }
  const sourcePaths = [...graph.nodes.values()]
    .map((node) => projectRelativePath(graph, node.file));
  for (const rawRoot of config.acyclicModuleRoots ?? []) {
    const root = normalizeProjectPath(rawRoot);
    if (!sourcePaths.some((file) => file.startsWith(`${root}/`))) {
      issues.push({
        rule: 'invalid-boundary-config',
        message: `Unknown acyclic module root ${root}.`,
      });
    }
  }
  const publicEntryIds = new Set(config.publicEntries.map((entry) => entry.id));
  const privateAreaIds = new Set(config.privateAreas.map((area) => area.id));
  for (const closure of config.entryClosures ?? []) {
    if (!publicEntryIds.has(closure.entryId)) {
      issues.push({
        rule: 'invalid-boundary-config',
        from: closure.entryId,
        message: privateAreaIds.has(closure.entryId)
          ? `Entry closure ${closure.entryId} names a private area; only a public entry has a closure.`
          : `Unknown entry closure ${closure.entryId}.`,
      });
    }
    for (const rawRoot of closure.allowedRoots) {
      const root = normalizeProjectPath(rawRoot);
      if (!sourcePaths.some((file) => isUnderRoot(file, root))) {
        issues.push({
          rule: 'invalid-boundary-config',
          from: closure.entryId,
          to: root,
          message: `Entry closure ${closure.entryId} allows root ${root}, which owns no production source.`,
        });
      }
    }
  }
  const knownAreas = new Set([...publicEntryIds, ...privateAreaIds]);
  // Targets of an exclusive family are reachable only through families that are exclusive too.
  const exclusiveTargets = new Map(config.allowedEntryFamilies
    .filter((family) => family.exclusive)
    .flatMap((family) => family.targetIds.map((targetId) => [targetId, family.id] as const)));
  const relationOwners = new Map<string, string>();
  for (const edge of config.allowedEntryEdges) {
    if (!knownAreas.has(edge.from) || !knownAreas.has(edge.to)) {
      issues.push({ rule: 'invalid-boundary-config', message: `Unknown allowed edge ${edge.from} -> ${edge.to}.` });
    }
    const exclusiveFamily = exclusiveTargets.get(edge.to);
    if (exclusiveFamily) {
      issues.push({
        rule: 'invalid-boundary-config',
        message: `Allowed edge ${edge.from} -> ${edge.to} bypasses exclusive entry family ${exclusiveFamily}; register ${edge.from} as a member instead.`,
      });
    }
    relationOwners.set(`${edge.from}\0${edge.to}`, 'explicit edge');
  }
  for (const family of config.allowedEntryFamilies) {
    if (family.exclusive) continue;
    for (const targetId of new Set(family.targetIds)) {
      const exclusiveFamily = exclusiveTargets.get(targetId);
      if (exclusiveFamily) {
        issues.push({
          rule: 'invalid-boundary-config',
          message: `Allowed entry family ${family.id} grants ${targetId}, which only exclusive entry family ${exclusiveFamily} may grant.`,
        });
      }
    }
  }
  for (const family of config.allowedEntryFamilies) {
    for (const sourceId of duplicates(family.sourceIds)) {
      issues.push({
        rule: 'invalid-boundary-config',
        message: `Allowed entry family ${family.id} has duplicate source ${sourceId}.`,
      });
    }
    for (const targetId of duplicates(family.targetIds)) {
      issues.push({
        rule: 'invalid-boundary-config',
        message: `Allowed entry family ${family.id} has duplicate target ${targetId}.`,
      });
    }
    for (const sourceId of new Set(family.sourceIds)) {
      if (!knownAreas.has(sourceId)) {
        issues.push({
          rule: 'invalid-boundary-config',
          message: `Allowed entry family ${family.id} has unknown source ${sourceId}.`,
        });
      }
    }
    for (const targetId of new Set(family.targetIds)) {
      if (!knownAreas.has(targetId)) {
        issues.push({
          rule: 'invalid-boundary-config',
          message: `Allowed entry family ${family.id} has unknown target ${targetId}.`,
        });
      }
    }
    for (const sourceId of new Set(family.sourceIds)) {
      for (const targetId of new Set(family.targetIds)) {
        const relation = `${sourceId}\0${targetId}`;
        const owner = relationOwners.get(relation);
        if (owner) {
          issues.push({
            rule: 'invalid-boundary-config',
            message: owner === 'explicit edge'
              ? `Allowed entry family ${family.id} duplicates explicit edge ${sourceId} -> ${targetId}.`
              : `Allowed entry families ${owner} and ${family.id} overlap at ${sourceId} -> ${targetId}.`,
          });
        } else {
          relationOwners.set(relation, family.id);
        }
      }
    }
  }
  return issues;
}

/** An explicit edge that no import uses still grants future permission, so it must be removed. */
function findUnusedEntryEdges(
  graph: ImportGraph,
  config: ModuleBoundaryConfig,
  areaOf: (file: string) => SourceArea | undefined,
): BoundaryIssue[] {
  const usedRelations = new Set<string>();
  for (const node of graph.nodes.values()) {
    const sourceArea = areaOf(projectRelativePath(graph, node.file));
    if (!sourceArea) continue;
    for (const edge of node.imports) {
      if (!edge.to) continue;
      const targetArea = areaOf(projectRelativePath(graph, edge.to));
      if (targetArea && targetArea.id !== sourceArea.id) {
        usedRelations.add(`${sourceArea.id}\0${targetArea.id}`);
      }
    }
  }
  return config.allowedEntryEdges
    .filter(({ from, to }) => !usedRelations.has(`${from}\0${to}`))
    .map(({ from, to }) => ({
      rule: 'unused-entry-edge',
      from,
      to,
      message: `Allowed edge ${from} -> ${to} has no production import; remove it.`,
    }));
}

/**
 * A public entry that no import outside its area reaches still grants future
 * permission, so it must be removed. Tests are not in the graph, so a barrel
 * kept alive only by tests is reported; a leaf that only unit tests from other
 * scopes import belongs in testSupportEntries. Package exports are exempt:
 * they are consumer surfaces owned by package.json and also reached from CSS,
 * tests and tooling outside this graph. So are the sources an App `imports`
 * pattern exposes: only removing the source removes them.
 */
function findUnusedPublicEntries(
  graphs: readonly ImportGraph[],
  config: ModuleBoundaryConfig,
  patternEntryFiles: ReadonlySet<string>,
  areaOf: (file: string) => SourceArea | undefined,
): BoundaryIssue[] {
  const reachedFiles = new Set<string>();
  for (const graph of graphs) {
    for (const node of graph.nodes.values()) {
      const sourceArea = areaOf(projectRelativePath(graph, node.file));
      for (const edge of node.imports) {
        if (!edge.to) continue;
        const targetPath = projectRelativePath(graph, edge.to);
        if (areaOf(targetPath)?.id !== sourceArea?.id) reachedFiles.add(targetPath);
      }
    }
  }
  return config.publicEntries.flatMap((entry) => publicEntriesOf(entry)
    .filter(({ entryFile, importPath }) => (
      !isPackageExportSpecifier(importPath)
      && !patternEntryFiles.has(normalizeProjectPath(entryFile))
      && !reachedFiles.has(normalizeProjectPath(entryFile))
    ))
    .map(({ entryFile }) => ({
      rule: 'unused-public-entry' as const,
      from: entryFile,
      message: `Public entry of ${entry.id} has no import from outside its area; remove it.`,
    })));
}

function isPackageExportSpecifier(importPath: string): boolean {
  return !importPath.startsWith('@/') && !importPath.startsWith('#');
}

/** Areas ordered most specific first, so findArea returns a file's owner. */
export function createSourceAreas(config: ModuleBoundaryConfig): SourceArea[] {
  return [
    ...config.publicEntries.map((entry) => ({
      id: entry.id,
      sourceRoot: normalizeProjectPath(entry.sourceRoot),
      runtimeKind: entry.runtimeKind,
      publicEntries: publicEntriesOf(entry).map((publicEntry) => ({
        entryFile: normalizeProjectPath(publicEntry.entryFile),
        importPath: publicEntry.importPath,
      })),
    })),
    ...config.privateAreas.map((area) => ({
      id: area.id,
      sourceRoot: normalizeProjectPath(area.sourceRoot),
      runtimeKind: area.runtimeKind,
    })),
  ].sort((left, right) => right.sourceRoot.length - left.sourceRoot.length);
}

function publicEntriesOf(entry: ModuleBoundaryConfig['publicEntries'][number]) {
  return [{
    entryFile: entry.entryFile,
    importPath: entry.importPath,
  }, ...(entry.additionalEntries ?? [])];
}

/** Whether `file` is `root` itself or lies below it. */
function isUnderRoot(file: string, root: string): boolean {
  return file === root || file.startsWith(`${root}/`);
}

export function findArea(file: string, areas: readonly SourceArea[]): SourceArea | undefined {
  return areas.find((area) => isUnderRoot(file, area.sourceRoot));
}

function isStrictPath(file: string, config: ModuleBoundaryConfig): boolean {
  return config.strictSourceRoots.some((root) => isUnderRoot(file, normalizeProjectPath(root)));
}

function isRetiredPath(file: string, config: ModuleBoundaryConfig): boolean {
  return config.retiredSourceRoots.some((root) => isUnderRoot(file, normalizeProjectPath(root)));
}

function isAppPath(file: string): boolean {
  return appSourceRoot(file) !== null;
}

function appSourceRoot(file: string): string | null {
  const normalized = normalizeProjectPath(file);
  if (normalized === 'src/app' || normalized.startsWith('src/app/')) return 'src/app';
  const match = normalized.match(/^(apps\/[^/]+\/src)(?:\/|$)/u);
  return match?.[1] ?? null;
}

function isNextRouteConventionFile(graph: ImportGraph, file: string): boolean {
  const relative = projectRelativePath(graph, file);
  const baseName = path.posix.basename(relative).replace(/\.[^.]+$/u, '');
  return /^(?:apps\/[^/]+\/)?src\/app\//u.test(relative) && routeConventionNames.has(baseName);
}

function isServerSensitiveSpecifier(specifier: string): boolean {
  return serverSensitiveImports.has(specifier) || nodeBuiltins.has(specifier);
}

function issueKey(issue: Pick<BoundaryIssue, 'rule' | 'from' | 'to'>): string {
  return `${issue.rule}\0${issue.from ?? ''}\0${issue.to ?? ''}`;
}

function duplicates(values: readonly string[]): string[] {
  const seen = new Set<string>();
  const duplicate = new Set<string>();
  for (const value of values) {
    if (seen.has(value)) duplicate.add(value);
    seen.add(value);
  }
  return [...duplicate].sort();
}

function deduplicateIssues(issues: readonly BoundaryIssue[]): BoundaryIssue[] {
  return [...new Map(issues.map((issue) => [issueKey(issue), issue])).values()];
}

function sortIssues(issues: readonly BoundaryIssue[]): BoundaryIssue[] {
  return [...issues].sort((left, right) => issueKey(left).localeCompare(issueKey(right)));
}

function stronglyConnectedComponents(adjacency: ReadonlyMap<string, readonly string[]>): string[][] {
  let nextIndex = 0;
  const index = new Map<string, number>();
  const lowLink = new Map<string, number>();
  const stack: string[] = [];
  const onStack = new Set<string>();
  const components: string[][] = [];

  const visit = (node: string): void => {
    index.set(node, nextIndex);
    lowLink.set(node, nextIndex);
    nextIndex += 1;
    stack.push(node);
    onStack.add(node);

    for (const target of adjacency.get(node) ?? []) {
      if (!index.has(target)) {
        visit(target);
        lowLink.set(node, Math.min(lowLink.get(node) ?? 0, lowLink.get(target) ?? 0));
      } else if (onStack.has(target)) {
        lowLink.set(node, Math.min(lowLink.get(node) ?? 0, index.get(target) ?? 0));
      }
    }

    if (lowLink.get(node) !== index.get(node)) return;
    const component: string[] = [];
    let current: string;
    do {
      current = stack.pop() as string;
      onStack.delete(current);
      component.push(current);
    } while (current !== node);
    components.push(component);
  };

  for (const node of adjacency.keys()) {
    if (!index.has(node)) visit(node);
  }
  return components;
}
